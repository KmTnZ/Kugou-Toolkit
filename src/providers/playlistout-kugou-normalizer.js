import { parsePlaylistJson } from "../importers/playlist-json.js";

export function normalizePlaylistOutKugou(source) {
  if (!source || !Array.isArray(source.tracks) || source.tracks.length === 0) {
    throw new Error("Kugou returned no usable playlist tracks.");
  }

  const playlist = parsePlaylistJson({
    name: source.name || "Kugou Playlist",
    description: source.description || "",
    provider: "kugou",
    id: String(source.id || source.sourceUrl || "unknown"),
    creator: source.creator || "",
    coverUrl: source.coverUrl || "",
    sourceUrl: source.sourceUrl || "",
    createTime: source.createTime ?? null,
    playCount: source.playCount ?? null,
    reportedTrackCount: source.trackCount ?? null,
    tags: Array.isArray(source.tags) ? source.tags : [],
    retrieval: source.retrieval || null,
    tracks: source.tracks.map((track) => ({
      title: track.title || "Unknown track",
      artists: track.artist ? String(track.artist).split(/[,，、]/).map((name) => name.trim()).filter(Boolean) : [],
      album: track.album || "",
      durationMs: Number.isFinite(Number(track.durationMs)) ? Number(track.durationMs) : null,
      hash: track.id || "",
      producers: track.producers || [],
      coverUrl: track.coverUrl || ""
    }))
  })[0];

  return Object.freeze({
    ...playlist,
    sourceId: "kugou-" + String(source.id || source.sourceUrl || "unknown"),
    description: source.description || playlist.description
  });
}
