import { normalizePlaylist } from "../domain/playlist.js";

export function createLibraryStore(storage, key = "kugou-toolkit-library-v1") {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new TypeError("A storage object with getItem and setItem methods is required.");
  }

  function read() {
    const raw = storage.getItem(key);
    if (!raw) return [];
    let records;
    try {
      records = JSON.parse(raw);
    } catch {
      throw new Error("The saved library data is not valid JSON.");
    }
    if (!Array.isArray(records)) throw new Error("The saved library data has an invalid format.");
    return records.map((record) => ({
      id: record.id,
      playlist: normalizePlaylist(record.playlist),
      addedAt: record.addedAt
    }));
  }

  function write(records) {
    storage.setItem(key, JSON.stringify(records));
  }

  function list() {
    return read();
  }

  function add(input, id) {
    const playlist = normalizePlaylist(input);
    const records = read();
    const recordId = id ?? playlist.sourceId ?? "library-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    if (records.some((record) => record.id === recordId)) {
      return Object.freeze({ added: false, duplicate: true, record: records.find((record) => record.id === recordId) });
    }
    const record = { id: recordId, playlist, addedAt: new Date().toISOString() };
    write([...records, record]);
    return Object.freeze({ added: true, duplicate: false, record });
  }

  function remove(id) {
    const records = read();
    const next = records.filter((record) => record.id !== id);
    if (next.length === records.length) return false;
    write(next);
    return true;
  }

  function clear() {
    write([]);
  }

  function replace(id, input) {
    const records = read();
    const index = records.findIndex((record) => record.id === id);
    if (index < 0) return null;
    records[index] = { ...records[index], playlist: normalizePlaylist(input) };
    write(records);
    return records[index];
  }

  return Object.freeze({ list, add, remove, clear, replace });
}
