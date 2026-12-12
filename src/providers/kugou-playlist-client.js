import { normalizePlaylistOutKugou } from "./playlistout-kugou-normalizer.js";
import { fetchKugouTrackDetails } from "./playlistout-api-fallback.js";

export { fetchKugouTrackDetails };

/**
 * Parse a Kugou playlist with the vendored Playlist Out provider only.
 * No third-party playlist resolver is used as a fallback.
 */
export async function fetchKugouPlaylist(input, options = {}) {
  const query = String(input ?? "").trim();
  if (!query) throw new TypeError("Paste a Kugou playlist link or share text first.");
  if (query.length > 2048) throw new TypeError("The playlist input is too long.");

  const provider = options.provider || (await import("./playlistout/worker/src/providers/kugou/index.ts")).kugouProvider;
  const resolved = await provider.parse(query, options.auth);
  return normalizePlaylistOutKugou(resolved);
}
