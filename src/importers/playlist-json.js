import { normalizePlaylist } from "../domain/playlist.js";

function firstValue(object, keys) {
  for (const key of keys) {
    const value = object?.[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function asText(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  return "";
}

function normalizeArtistNames(value) {
  if (Array.isArray(value)) {
    return value.flatMap((artist) => {
      if (typeof artist === "string") return [artist];
      if (artist && typeof artist === "object") {
        const name = firstValue(artist, ["name", "author_name", "author"]);
        return name ? [asText(name)] : [];
      }
      return [];
    }).filter(Boolean);
  }
  if (typeof value === "string") {
    return value.split(/[;,，、]/).map((name) => name.trim()).filter(Boolean);
  }
  if (value && typeof value === "object") {
    const name = firstValue(value, ["name", "author_name", "author"]);
    return name ? [asText(name)] : [];
  }
  return [];
}

function normalizeRawTrack(raw, index) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TypeError(`Track at index ${index} must be an object.`);
  }

  const title = asText(firstValue(raw, ["title", "name", "songname", "song_name", "filename"]));
  if (!title) throw new TypeError(`Track at index ${index} has no supported title field.`);

  const artists = normalizeArtistNames(firstValue(raw, ["artists", "artist", "author", "singer", "singers"]));
  const identifiers = Array.isArray(raw.identifiers) ? [...raw.identifiers] : [];
  const hash = firstValue(raw, ["hash", "FileHash", "file_hash", "audio_hash"]);
  const songId = firstValue(raw, ["songId", "song_id", "audio_id", "AudioId", "id"]);

  if (hash) identifiers.push({ provider: "kugou-hash", id: asText(hash) });
  else if (songId) identifiers.push({ provider: "kugou-song-id", id: asText(songId) });

  const durationSeconds = firstValue(raw, ["duration", "timelength", "time_length"]);
  let durationMs = firstValue(raw, ["durationMs", "duration_ms"]);
  if (durationMs === undefined && Number.isFinite(Number(durationSeconds))) {
    const numeric = Number(durationSeconds);
    durationMs = numeric > 10000 ? numeric : numeric * 1000;
  }

  return {
    title,
    artists,
    album: asText(firstValue(raw, ["album", "album_name", "albumname"])) || null,
    durationMs: Number.isFinite(Number(durationMs)) && durationMs !== null ? Number(durationMs) : null,
    isrc: asText(raw.isrc) || null,
    identifiers,
    producers: firstValue(raw, ["producers", "producer", "composer", "arranger"]),
    coverUrl: asText(firstValue(raw, ["coverUrl", "cover", "img", "image", "albumArt"])) || null,
    genres: Array.isArray(raw.genres) ? raw.genres : Array.isArray(raw.tags) ? raw.tags : [],
    styleEvidence: Array.isArray(raw.styleEvidence) ? raw.styleEvidence : []
  };
}

function extractPlaylistObjects(payload) {
  if (Array.isArray(payload)) {
    if (payload.length === 0) throw new TypeError("The JSON file contains no playlists.");
    if (payload.every((item) => item && typeof item === "object" && Array.isArray(item.tracks ?? item.songs ?? item.song_list))) {
      return payload;
    }
    throw new TypeError("A top-level array must contain playlist objects.");
  }

  if (!payload || typeof payload !== "object") {
    throw new TypeError("Playlist JSON must contain an object or an array of playlist objects.");
  }

  if (Array.isArray(payload.playlists)) return payload.playlists;
  if (payload.playlist && typeof payload.playlist === "object" && !Array.isArray(payload.playlist)) {
    return [payload.playlist];
  }

  const nested = payload.data && typeof payload.data === "object" ? payload.data : null;
  if (nested && Array.isArray(nested.playlists)) return nested.playlists;

  return [payload];
}

export function parsePlaylistJson(input, options = {}) {
  let payload = input;
  if (typeof input === "string") {
    try {
      payload = JSON.parse(input);
    } catch {
      throw new SyntaxError("The selected file is not valid JSON.");
    }
  }

  const playlistObjects = extractPlaylistObjects(payload);
  return playlistObjects.map((raw, playlistIndex) => {
    const tracksRaw = firstValue(raw, ["tracks", "songs", "song_list", "list"]);
    if (!Array.isArray(tracksRaw)) {
      throw new TypeError(`Playlist at index ${playlistIndex} has no supported track array.`);
    }

    const name = asText(firstValue(raw, ["name", "title", "listname", "playlist_name"])) ||
      options.fallbackName || `Imported Playlist ${playlistIndex + 1}`;
    const sourceId = asText(firstValue(raw, ["sourceId", "id", "listid", "playlist_id"])) || null;
    const tracks = tracksRaw.map(normalizeRawTrack);

    return normalizePlaylist({
      name,
      description: asText(raw.description) || null,
      provider: asText(raw.provider) || "kugou",
      sourceId,
      creator: asText(firstValue(raw, ["creator", "author", "username"])) || null,
      coverUrl: asText(firstValue(raw, ["coverUrl", "cover", "img", "image"])) || null,
      sourceUrl: asText(raw.sourceUrl) || null,
      createTime: firstValue(raw, ["createTime", "create_time", "ctime"]) ?? null,
      playCount: firstValue(raw, ["playCount", "play_count", "playcount"]) ?? null,
      reportedTrackCount: firstValue(raw, ["reportedTrackCount", "trackCount", "count"]) ?? null,
      tags: Array.isArray(raw.tags) ? raw.tags : [],
      retrieval: raw.retrieval ?? null,
      tracks
    });
  });
}
