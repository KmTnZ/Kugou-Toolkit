import { normalizePlaylist } from "../domain/playlist.js";
import { normalizeTrack } from "../domain/track.js";

const DEFAULT_KEY = "kugou-toolkit-library-v1";

function makeId(prefix = "library") {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
}
function validDate(value, fallback) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : new Date(fallback).toISOString();
}
function uniqueName(name, records, excludeId = null) {
  const base = String(name ?? "").trim() || "Untitled playlist";
  const taken = new Set(records.filter((record) => record.id !== excludeId)
    .map((record) => record.playlist.name.toLocaleLowerCase()));
  if (!taken.has(base.toLocaleLowerCase())) return base;
  let suffix = 1;
  while (taken.has((base + " (" + suffix + ")").toLocaleLowerCase())) suffix += 1;
  return base + " (" + suffix + ")";
}
function withTrackTimes(input, playlistAddedAt) {
  const playlist = normalizePlaylist(input);
  const base = new Date(playlistAddedAt).getTime();
  const rawTimes = playlist.tracks.map((track) => {
    const stamp = track.addedAt ? new Date(track.addedAt).getTime() : NaN;
    return Number.isFinite(stamp) ? stamp : null;
  });
  const times = rawTimes.slice();
  const knownIndexes = rawTimes.map((value, index) => value === null ? -1 : index).filter((index) => index >= 0);

  if (!knownIndexes.length) {
    times.forEach((_, index) => { times[index] = base + index; });
  } else {
    for (let index = 0; index < times.length; index += 1) {
      if (times[index] !== null) continue;
      const previousIndex = [...Array(index).keys()].reverse().find((candidate) => times[candidate] !== null);
      const nextIndex = rawTimes.findIndex((value, candidate) => candidate > index && value !== null);
      if (previousIndex !== undefined && previousIndex >= 0 && nextIndex >= 0) {
        const step = (rawTimes[nextIndex] - times[previousIndex]) / (nextIndex - previousIndex);
        times[index] = Math.round(times[previousIndex] + step * (index - previousIndex));
      } else if (previousIndex !== undefined && previousIndex >= 0) {
        times[index] = times[previousIndex] + (index - previousIndex);
      } else if (nextIndex >= 0) {
        times[index] = rawTimes[nextIndex] - (nextIndex - index);
      } else {
        times[index] = base + index;
      }
    }
  }

  const tracks = playlist.tracks.map((track, index) => normalizeTrack({
    ...track,
    addedAt: track.addedAt || new Date(Number.isFinite(times[index]) ? times[index] : base + index).toISOString()
  }));
  return normalizePlaylist({ ...playlist, tracks });
}
function sameTrack(left, right) {
  const ids = new Set((left.identifiers || []).map((item) => item.provider + ":" + item.id));
  if ((right.identifiers || []).some((item) => ids.has(item.provider + ":" + item.id))) return true;
  return left.title.toLocaleLowerCase() === right.title.toLocaleLowerCase() &&
    (left.artists || []).join("|").toLocaleLowerCase() === (right.artists || []).join("|").toLocaleLowerCase();
}

export function createLibraryStore(storage, key = DEFAULT_KEY) {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new TypeError("A storage object with getItem and setItem methods is required.");
  }

  function read() {
    const raw = storage.getItem(key);
    if (!raw) return { records: [], trash: [] };
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch { throw new Error("The saved library data is not valid JSON."); }
    const legacy = Array.isArray(parsed);
    const sourceRecords = legacy ? parsed : parsed?.playlists;
    if (!Array.isArray(sourceRecords)) throw new Error("The saved library data has an invalid format.");
    const records = sourceRecords.map((record, index) => {
      const addedAt = validDate(record.addedAt, Date.now() + index);
      const playlist = withTrackTimes(record.playlist, addedAt);
      return {
        id: String(record.id || playlist.sourceId || makeId()),
        playlist,
        addedAt,
        updatedAt: validDate(record.updatedAt, addedAt),
        order: Number.isFinite(record.order) ? record.order : index
      };
    });
    const trash = legacy || !Array.isArray(parsed.trash) ? [] : parsed.trash.filter((entry) => entry && typeof entry === "object");
    return { records, trash };
  }

  function write(data) {
    storage.setItem(key, JSON.stringify({
      version: 2,
      playlists: data.records,
      trash: data.trash
    }));
  }

  function ordered(records) {
    return records.slice().sort((a, b) => a.order - b.order || b.addedAt.localeCompare(a.addedAt));
  }
  function list() {
    return ordered(read().records);
  }
  function listTrash() {
    return read().trash.slice().sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  }
  function makeRecord(input, records, { id, addedAt, order } = {}) {
    const stamp = addedAt || new Date().toISOString();
    const source = normalizePlaylist(input);
    const playlist = withTrackTimes({
      ...source,
      name: uniqueName(source.name, records)
    }, stamp);
    return {
      id: id || makeId(),
      playlist,
      addedAt: stamp,
      updatedAt: stamp,
      order: Number.isFinite(order) ? order : (records.length ? Math.min(...records.map((item) => item.order)) - 1 : 0)
    };
  }

  function add(input, id) {
    const data = read();
    const source = normalizePlaylist(input);
    const recordId = id ?? source.sourceId ?? makeId();
    const existing = data.records.find((record) => record.id === recordId);
    if (existing) return Object.freeze({ added: false, duplicate: true, record: existing });
    const record = makeRecord(source, data.records, { id: recordId });
    data.records.push(record);
    write(data);
    return Object.freeze({ added: true, duplicate: false, record });
  }

  function create(name = "New playlist") {
    const data = read();
    const record = makeRecord({ name, provider: "Library", tracks: [] }, data.records);
    data.records.push(record);
    write(data);
    return record;
  }

  function rename(id, name) {
    const data = read();
    const index = data.records.findIndex((record) => record.id === id);
    if (index < 0) return null;
    const cleaned = String(name ?? "").trim();
    if (!cleaned) throw new TypeError("Playlist name cannot be empty.");
    const record = data.records[index];
    record.playlist = normalizePlaylist({
      ...record.playlist,
      name: uniqueName(cleaned, data.records, id)
    });
    record.updatedAt = new Date().toISOString();
    write(data);
    return record;
  }

  function replace(id, input) {
    const data = read();
    const index = data.records.findIndex((record) => record.id === id);
    if (index < 0) return null;
    const previous = data.records[index];
    const next = normalizePlaylist(input);
    previous.playlist = withTrackTimes(next, previous.addedAt);
    previous.updatedAt = new Date().toISOString();
    write(data);
    return previous;
  }

  function addTrack(id, input, options = {}) {
    const data = read();
    const record = data.records.find((item) => item.id === id);
    if (!record) return Object.freeze({ added: false, missing: true, record: null });
    const track = normalizeTrack(input);
    if (record.playlist.tracks.some((current) => sameTrack(current, track))) {
      return Object.freeze({ added: false, duplicate: true, record });
    }
    const lastStamp = record.playlist.tracks.reduce((latest, item) => Math.max(latest, new Date(item.addedAt || 0).getTime() || 0), 0);
    const nextStamp = Math.max(Date.now(), lastStamp + 1);
    const addedTrack = normalizeTrack({
      ...track,
      addedAt: options.preserveAddedAt && track.addedAt ? track.addedAt : new Date(nextStamp).toISOString()
    });
    record.playlist = normalizePlaylist({
      ...record.playlist,
      tracks: [...record.playlist.tracks, addedTrack]
    });
    record.updatedAt = new Date().toISOString();
    write(data);
    return Object.freeze({ added: true, duplicate: false, record, track: addedTrack });
  }

  function removeTrack(id, index) {
    const data = read();
    const record = data.records.find((item) => item.id === id);
    if (!record || !Number.isInteger(index) || index < 0 || index >= record.playlist.tracks.length) return false;
    const [track] = record.playlist.tracks.slice(index, index + 1);
    record.playlist = normalizePlaylist({
      ...record.playlist,
      tracks: record.playlist.tracks.filter((_, trackIndex) => trackIndex !== index)
    });
    record.updatedAt = new Date().toISOString();
    data.trash.push({
      id: makeId("trash"),
      type: "track",
      playlistId: id,
      playlistName: record.playlist.name,
      track,
      originalIndex: index,
      deletedAt: new Date().toISOString()
    });
    write(data);
    return true;
  }

  function remove(id) {
    const data = read();
    const index = data.records.findIndex((record) => record.id === id);
    if (index < 0) return false;
    const [record] = data.records.splice(index, 1);
    data.trash.push({
      id: makeId("trash"),
      type: "playlist",
      record,
      playlistName: record.playlist.name,
      deletedAt: new Date().toISOString()
    });
    write(data);
    return true;
  }

  function restoreTrash(trashId) {
    const data = read();
    const index = data.trash.findIndex((entry) => entry.id === trashId);
    if (index < 0) return null;
    const [entry] = data.trash.splice(index, 1);
    if (entry.type === "playlist" && entry.record?.playlist) {
      const restored = { ...entry.record };
      if (data.records.some((record) => record.id === restored.id)) restored.id = makeId();
      restored.playlist = normalizePlaylist({
        ...restored.playlist,
        name: uniqueName(restored.playlist.name, data.records)
      });
      restored.updatedAt = new Date().toISOString();
      restored.order = data.records.length ? Math.min(...data.records.map((record) => record.order)) - 1 : 0;
      data.records.push(restored);
      write(data);
      return restored;
    }
    if (entry.type === "track" && entry.track) {
      let record = data.records.find((item) => item.id === entry.playlistId);
      if (!record) {
        record = makeRecord({ name: entry.playlistName || "Recovered playlist", provider: "Library", tracks: [] }, data.records);
        data.records.push(record);
      }
      const tracks = record.playlist.tracks.slice();
      tracks.splice(Math.min(Math.max(0, entry.originalIndex ?? tracks.length), tracks.length), 0, normalizeTrack(entry.track));
      record.playlist = normalizePlaylist({ ...record.playlist, tracks });
      record.updatedAt = new Date().toISOString();
      write(data);
      return record;
    }
    data.trash.splice(index, 0, entry);
    return null;
  }

  function deleteTrash(trashId) {
    const data = read();
    const next = data.trash.filter((entry) => entry.id !== trashId);
    if (next.length === data.trash.length) return false;
    data.trash = next;
    write(data);
    return true;
  }
  function clearTrash() {
    const data = read();
    data.trash = [];
    write(data);
  }
  function clear() {
    const data = read();
    data.records = [];
    data.trash = [];
    write(data);
  }

  function reorder(ids) {
    const data = read();
    const positions = new Map(ids.map((id, index) => [id, index]));
    const moved = data.records.filter((record) => positions.has(record.id));
    const untouched = data.records.filter((record) => !positions.has(record.id));
    moved.forEach((record) => { record.order = positions.get(record.id); });
    const combined = [...moved, ...untouched].sort((a, b) => a.order - b.order);
    combined.forEach((record, index) => { record.order = index; });
    data.records = combined;
    write(data);
    return ordered(data.records);
  }

  function reorderTracks(id, indexes) {
    const data = read();
    const record = data.records.find((item) => item.id === id);
    if (!record || !Array.isArray(indexes) || indexes.length !== record.playlist.tracks.length) return false;
    const seen = new Set(indexes);
    if (seen.size !== indexes.length || indexes.some((value) => !Number.isInteger(value) || value < 0 || value >= indexes.length)) return false;
    record.playlist = normalizePlaylist({
      ...record.playlist,
      tracks: indexes.map((index) => record.playlist.tracks[index])
    });
    record.updatedAt = new Date().toISOString();
    write(data);
    return true;
  }

  return Object.freeze({
    list, listTrash, add, create, rename, replace, addTrack, removeTrack,
    remove, restoreTrash, deleteTrash, clearTrash, clear, reorder, reorderTracks
  });
}
