import { fetchPlaylistOutResolved, fetchKugouTrackDetails } from "./playlistout-api-fallback.js";

export { fetchKugouTrackDetails };

/**
 * Resolve Kugou playlist links through the existing Playlist Out API.
 * Keep short-link handling on the API side; do not invoke the vendored local parser here.
 */
export async function fetchKugouPlaylist(input, options = {}) {
  const query = String(input ?? "").trim();
  if (!query) throw new TypeError("Paste a Kugou playlist link or share text first.");
  if (query.length > 2048) throw new TypeError("The playlist input is too long.");

  return fetchPlaylistOutResolved(query, { ...options, platform: "kugou" });
}
