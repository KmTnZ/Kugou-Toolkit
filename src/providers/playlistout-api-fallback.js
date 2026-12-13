import { parsePlaylistJson } from "../importers/playlist-json.js";

const API_BASE = "https://playlistout-api.lengxiqwq.com/api/v1";
const REQUEST_TIMEOUT_MS = 25000;

function normalizeResolverTrack(track) {
  const rawId = String(track?.id ?? "").trim();
  const hash = String(track?.hash ?? track?.FileHash ?? (/^[a-f\d]{32}$/i.test(rawId) ? rawId : "")).trim();
  return {
    title: track?.title ?? track?.name ?? track?.filename ?? "",
    addedAt: track?.addedAt ?? track?.added_at ?? track?.addTime ?? track?.add_time ?? track?.addtime ?? track?.createTime ?? track?.create_time ?? null,
    artist: track?.artist ?? track?.artists ?? track?.singer ?? "",
    album: track?.album ?? track?.albumName ?? track?.album_name ?? "",
    durationMs: track?.durationMs != null && Number.isFinite(Number(track.durationMs))
      ? Number(track.durationMs)
      : track?.duration_ms != null && Number.isFinite(Number(track.duration_ms)) ? Number(track.duration_ms) : null,
    coverUrl: track?.coverUrl ?? track?.cover_url ?? track?.cover ?? track?.img ?? "",
    hash,
    id: hash ? undefined : rawId,
    songId: track?.songId ?? track?.song_id ?? track?.audio_id ?? undefined,
    albumAudioId: track?.album_audio_id ?? track?.albumAudioId ?? undefined,
    producers: track?.producers ?? track?.composer ?? undefined,
    rawMetadata: track
  };
}

export async function fetchPlaylistOutResolved(input, options = {}) {
  const query = String(input ?? "").trim();
  if (!query) throw new TypeError("Paste a Kugou playlist link or share text first.");
  if (query.length > 2048) throw new TypeError("The playlist input is too long.");

  const endpoint = new URL(API_BASE + "/resolve");
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("type", "playlist");
  endpoint.searchParams.set("platform", options.platform || "kugou");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const externalSignal = options.signal;
  const abortFromExternal = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", abortFromExternal, { once: true });
  }

  let response;
  let payload;
  try {
    response = await (options.fetch ?? fetch)(endpoint, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal
    });
    payload = await response.json();
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Playlist parsing timed out. Please try again.");
    if (response) {
      throw new Error("The playlist resolver returned an unreadable response (HTTP " + response.status + ").");
    }
    throw new Error("Could not reach the playlist resolver. Check your connection and try again.");
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", abortFromExternal);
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
  if (envelope?.kind !== "playlist" || envelope?.platform !== (options.platform || "kugou")) {
    throw new Error("The resolver did not return a " + (options.platform || "kugou") + " playlist.");
  }

  const result = envelope.result;
  if (!result || !Array.isArray(result.tracks) || result.tracks.length === 0) {
    throw new Error("The resolver returned no playlist tracks.");
  }

  const playlist = parsePlaylistJson({
    name: result.name || "Kugou Playlist",
    description: result.description || "",
    provider: options.platform || "kugou",
    id: String(result.id ?? result.sourceId ?? query),
    tracks: result.tracks.map(normalizeResolverTrack)
  })[0];

  return Object.freeze({
    ...playlist,
    sourceId: (options.platform || "kugou") + "-" + String(result.id ?? result.sourceId ?? query),
    sourceUrl: query,
    reportedTrackCount: Number(result.trackCount) || playlist.trackCount,
    description: result.trackCount && result.trackCount > result.tracks.length
      ? "Public preview: " + result.tracks.length + " of " + result.trackCount + " tracks returned."
      : playlist.description
  });
}


function parseKugouJson(text) {
  const clean = String(text ?? "").trim().replace(/^\uFEFF/, "");
  try { return JSON.parse(clean); } catch {}
  const jsonp = clean.match(/^[^(]+\(([\s\S]*)\);?$/);
  if (jsonp) {
    try { return JSON.parse(jsonp[1]); } catch {}
  }
  throw new Error("Kugou returned an unreadable song-detail response.");
}

export async function fetchKugouTrackDetails(track, options = {}) {
  const hash = track?.identifiers?.find((item) => item.provider === "kugou-hash")?.id
    ?? track?.hash
    ?? "";
  if (!/^[a-f\d]{32}$/i.test(String(hash))) {
    throw new Error("This track does not contain a 32-character Kugou hash ID.");
  }

  const target = new URL("https://m.kugou.com/app/i/getSongInfo.php");
  target.searchParams.set("cmd", "playInfo");
  target.searchParams.set("hash", hash);

  const urls = [
    target.toString(),
    "https://api.allorigins.win/raw?url=" + encodeURIComponent(target.toString()),
    "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(target.toString())
  ];
  const request = options.fetch ?? fetch;
  let lastError = null;

  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 9000);
    try {
      const response = await request(url, {
        method: "GET",
        headers: { Accept: "application/json, text/plain, */*" },
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const payload = parseKugouJson(await response.text());
      if (payload?.error || payload?.errcode && payload.errcode !== 0) {
        throw new Error("Kugou did not return song details for this hash.");
      }
      const title = payload.songName ?? payload.songname ?? payload.fileName ?? payload.file_name;
      if (!title) throw new Error("Kugou returned no song title for this hash.");
      return Object.freeze({
        title: String(title),
        artists: String(payload.singerName ?? payload.choricSinger ?? payload.singername ?? ""),
        album: String(payload.albumName ?? payload.album_name ?? ""),
        durationMs: Number(payload.timeLength ?? payload.timelength ?? 0) * 1000 || null,
        coverUrl: String(payload.imgUrl ?? payload.album_img ?? "").replace("{size}", "400"),
        hash: String(payload.hash ?? hash),
        singerId: payload.singerId ?? payload.singer_id ?? null,
        fileSize: Number(payload.fileSize ?? 0) || null,
        bitRate: Number(payload.bitRate ?? payload.bitrate ?? 0) || null
      });
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Could not retrieve song details by Kugou hash ID. " + (lastError?.message ?? ""));
}
