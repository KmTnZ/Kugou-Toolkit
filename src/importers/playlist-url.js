const KUGOU_HOSTS = new Set(["www.kugou.com", "kugou.com", "m.kugou.com", "www2.kugou.com"]);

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

  if (!["https:", "http:"].includes(url.protocol)) {
    throw new TypeError("Only HTTP and HTTPS playlist URLs are supported.");
  }
  if (!KUGOU_HOSTS.has(url.hostname.toLowerCase())) {
    throw new TypeError("This URL is not on a supported Kugou domain.");
  }

  const globalId = url.href.match(/gcid_[\w-]+/i)?.[0] ?? null;
  const pathId =
    url.pathname.match(/(?:playlist|songlist|special)\/(\d+)/i)?.[1] ??
    url.pathname.match(/yy\/special\/index\/(\d+)/i)?.[1] ??
    url.pathname.match(/yy\/special\/(\d+)/i)?.[1];
  const queryId =
    url.searchParams.get("id") ??
    url.searchParams.get("listid") ??
    url.searchParams.get("specialid");
  const globalNumericId = globalId?.match(/^gcid_\\d+_(\\d+)/i)?.[1] ?? null;
  const playlistId = pathId ?? queryId ?? globalNumericId;

  if (!playlistId && !globalId) {
    throw new TypeError("A Kugou playlist identifier could not be found in this URL.");
  }

  return Object.freeze({
    provider: "kugou",
    playlistId: playlistId && /^\d+$/.test(playlistId) ? playlistId : null,
    globalCollectionId: globalId,
    canonicalUrl: url.href
  });
}
