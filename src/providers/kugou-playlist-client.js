import { parseKugouPlaylistUrl } from "../importers/playlist-url.js";
import { parsePlaylistJson } from "../importers/playlist-json.js";

export async function fetchKugouPlaylist(input, options = {}) {
  const parsed = parseKugouPlaylistUrl(input);
  if (!parsed.playlistId) {
    throw new Error("This share link uses a global collection ID. Direct URL import currently supports numeric Kugou playlist IDs; import a JSON playlist file for this link.");
  }
  const endpoint = new URL("https://mobilecdn.kugou.com/api/v3/special/song");
  endpoint.search = new URLSearchParams({
    specialid: parsed.playlistId, page: "1",
    pagesize: String(options.pageSize ?? 500), format: "json"
  }).toString();
  let response;
  try {
    response = await fetch(endpoint, { headers: { Accept: "application/json" }, signal: options.signal });
  } catch {
    throw new Error("Kugou could not be reached from this browser. The provider may block cross-origin requests. JSON file import remains available.");
  }
  if (!response.ok) throw new Error("Kugou returned HTTP " + response.status + ".");
  const payload = await response.json();
  const info = payload?.data?.info;
  if (!Array.isArray(info) || info.length === 0) throw new Error("Kugou returned no tracks for this playlist.");
  const tracks = info.map((item) => ({
    title: item.songname || item.filename,
    artists: item.singername || "",
    duration: Number(item.duration) || 0,
    hash: item.hash || "",
    coverUrl: item.imgUrl || ""
  }));
  return parsePlaylistJson({
    name: payload?.data?.name || "Kugou Playlist " + parsed.playlistId,
    provider: "kugou", sourceId: "kugou-special-" + parsed.playlistId, tracks
  })[0];
}
