import { parsePlaylistJson } from "../importers/playlist-json.js";
import { kugouProvider } from "./playlistout/worker/src/providers/kugou/index.ts";
import { fetchPlaylistOutResolved, fetchKugouTrackDetails } from "./playlistout-api-fallback.js";

export { fetchKugouTrackDetails };

export function normalizePlaylistOutKugou(source) {
  if (!source || !Array.isArray(source.tracks) || source.tracks.length === 0) {
    throw new Error("Kugou returned no usable playlist tracks.");
  }

  const playlist = parsePlaylistJson({
    name: source.name || "Kugou Playlist",
    description: source.description || "",
    provider: "kugou",
    id: String(source.id || source.sourceUrl || "unknown"),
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
    description: source.description || playlist.description,
    sourceUrl: source.sourceUrl || null,
    retrieval: source.retrieval || null,
    reportedTrackCount: Number(source.trackCount) || playlist.trackCount
  });
}

function canUseResolverFallback(error) {
  return error?.name === "TypeError" ||
    error?.code === "UPSTREAM_ERROR" ||
    error?.code === "UPSTREAM_TIMEOUT";
}

export async function fetchKugouPlaylist(input, options = {}) {
  const query = String(input ?? "").trim();
  if (!query) throw new TypeError("Paste a Kugou playlist link or share text first.");
  if (query.length > 2048) throw new TypeError("The playlist input is too long.");

  try {
    const resolved = await kugouProvider.parse(query, options.auth);
    return normalizePlaylistOutKugou(resolved);
  } catch (error) {
    if (!options.disableResolverFallback && canUseResolverFallback(error)) {
      try {
        return await fetchPlaylistOutResolved(query, { ...options, platform: "kugou" });
      } catch (fallbackError) {
        fallbackError.message = "Local Kugou parsing failed (" + error.message + "). Resolver fallback also failed: " + fallbackError.message;
        throw fallbackError;
      }
    }
    throw error;
  }
}
