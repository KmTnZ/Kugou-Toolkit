import { normalizePlaylist } from "../domain/playlist.js";

function fingerprint(playlist) {
  const trackKeys = playlist.tracks.map((track) => {
    const kugou = track.identifiers.find((item) => /kugou/i.test(item.provider));
    return kugou
      ? `k:${kugou.id.toLowerCase()}`
      : `t:${track.title.normalize("NFKC").toLowerCase()}:${[...track.artists].map((name) => name.normalize("NFKC").toLowerCase()).sort().join("|")}`;
  });
  return trackKeys.join("\n");
}

export function createPlaylistQueue() {
  const entries = new Map();

  function add(input, metadata = {}) {
    const playlist = normalizePlaylist(input);
    const key = metadata.sourceKey ?? playlist.sourceId ?? `content:${fingerprint(playlist)}`;
    if (entries.has(key)) {
      return Object.freeze({ added: false, duplicate: true, entry: entries.get(key) });
    }

    const entry = Object.freeze({
      id: key,
      playlist,
      sourceUrl: metadata.sourceUrl ?? null,
      sourceFile: metadata.sourceFile ?? null,
      importedAt: metadata.importedAt ?? new Date().toISOString()
    });
    entries.set(key, entry);
    return Object.freeze({ added: true, duplicate: false, entry });
  }

  function remove(id) {
    return entries.delete(id);
  }

  function replace(id, input) {
    if (!entries.has(id)) return null;
    const previous = entries.get(id);
    const playlist = normalizePlaylist(input);
    const next = Object.freeze({ ...previous, playlist });
    entries.set(id, next);
    return next;
  }

  function clear() {
    entries.clear();
  }

  function list() {
    return [...entries.values()];
  }

  return Object.freeze({ add, remove, replace, clear, list, get size() { return entries.size; } });
}
