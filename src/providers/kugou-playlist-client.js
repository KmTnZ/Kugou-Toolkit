import { normalizePlaylistOutKugou } from "./playlistout-kugou-normalizer.js";
import { fetchPlaylistOutResolved, fetchKugouTrackDetails } from "./playlistout-api-fallback.js";

export { fetchKugouTrackDetails };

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
    const provider = options.provider || (await import("./playlistout/worker/src/providers/kugou/index.ts")).kugouProvider;
    const resolved = await provider.parse(query, options.auth);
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
