import { parsePlaylistJson } from "../importers/playlist-json.js";

const API_BASE = "https://playlistout-api.lengxiqwq.com/api/v1";
const REQUEST_TIMEOUT_MS = 25000;

function normalizeResolverTrack(track) {
  const rawId = String(track?.id ?? "").trim();
  const hash = String(track?.hash ?? track?.FileHash ?? (/^[a-f\d]{32}$/i.test(rawId) ? rawId : "")).trim();
  return {
    title: track?.title ?? track?.name ?? track?.filename ?? "",
    artist: track?.artist ?? track?.artists ?? track?.singer ?? "",
    album: track?.album ?? track?.albumName ?? track?.album_name ?? "",
    durationMs: Number.isFinite(Number(track?.durationMs))
      ? Number(track.durationMs)
      : Number.isFinite(Number(track?.duration_ms)) ? Number(track.duration_ms) : null,
    coverUrl: track?.coverUrl ?? track?.cover_url ?? track?.cover ?? track?.img ?? "",
    hash,
    id: hash ? undefined : rawId,
    songId: track?.songId ?? track?.song_id ?? track?.audio_id ?? undefined,
    albumAudioId: track?.album_audio_id ?? track?.albumAudioId ?? undefined,
    producers: track?.producers ?? track?.composer ?? undefined,
    rawMetadata: track
  };
}

export async function fetchKugouPlaylist(input, options = {}) {
  const query = String(input ?? "").trim();
  if (!query) throw new TypeError("Paste a Kugou playlist link or share text first.");
  if (query.length > 2048) throw new TypeError("The playlist input is too long.");

  const endpoint = new URL(API_BASE + "/resolve");
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("type", "playlist");
  endpoint.searchParams.set("platform", "kugou");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }

  let response;
  try {
    response = await (options.fetch ?? fetch)(endpoint, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Playlist parsing timed out. Please try again.");
    throw new Error("Could not reach the playlist resolver. Check your connection and try again.");
  } finally {
    clearTimeout(timeoutId);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The playlist resolver returned an unreadable response (HTTP " + response.status + ").");
  }

  if (!response.ok || !payload?.success) {
    const code = payload?.error?.code;
    if (response.status === 429 || code === "RATE_LIMITED") {
      throw new Error("The playlist resolver is busy. Wait a moment before trying again.");
    }
    if (code === "AMBIGUOUS_INPUT") {
      throw new Error("The link is ambiguous. Paste the complete Kugou share link.");
    }
    if (code === "PLAYLIST_NOT_FOUND") throw new Error("The public Kugou playlist could not be found.");
    if (code === "UNSUPPORTED_URL") throw new Error("This link format is not supported by the resolver.");
    throw new Error(payload?.error?.message || "Playlist parsing failed.");
  }

  const envelope = payload.data;
  if (envelope?.kind !== "playlist" || envelope?.platform !== "kugou") {
    throw new Error("The resolver did not return a Kugou playlist.");
  }

  const result = envelope.result;
  if (!result || !Array.isArray(result.tracks) || result.tracks.length === 0) {
    throw new Error("The resolver returned no playlist tracks.");
  }

  const playlist = parsePlaylistJson({
    name: result.name || "Kugou Playlist",
    description: result.description || "",
    provider: "kugou",
    id: String(result.id ?? result.sourceId ?? query),
    tracks: result.tracks.map(normalizeResolverTrack)
  })[0];

  return Object.freeze({
    ...playlist,
    sourceId: "kugou-" + String(result.id ?? result.sourceId ?? query),
    description: result.trackCount && result.trackCount > result.tracks.length
      ? "Public preview: " + result.tracks.length + " of " + result.trackCount + " tracks returned."
      : playlist.description
  });
}
