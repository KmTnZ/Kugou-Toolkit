const KUGOU_HOSTS = new Set([
  "www.kugou.com",
  "kugou.com",
  "m.kugou.com",
  "www2.kugou.com"
]);

export function parseKugouPlaylistUrl(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError("Enter a Kugou playlist URL.");
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new TypeError("Enter a valid absolute URL.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new TypeError("Only HTTP and HTTPS playlist URLs are supported.");
  }

  if (!KUGOU_HOSTS.has(url.hostname.toLowerCase())) {
    throw new TypeError("This URL is not on a supported Kugou domain.");
  }

  const pathMatch =
    url.pathname.match(/(?:playlist|songlist)\/(\d+)/i) ??
    url.pathname.match(/yy\/special\/(\d+)/i);
  const queryId = url.searchParams.get("id") ?? url.searchParams.get("listid");
  const playlistId = pathMatch?.[1] ?? queryId;

  if (!playlistId || !/^\d+$/.test(playlistId)) {
    throw new TypeError("A Kugou playlist identifier could not be found in this URL.");
  }

  return Object.freeze({
    provider: "kugou",
    playlistId,
    canonicalUrl: `https://www.kugou.com/playlist/${playlistId}`
  });
}
