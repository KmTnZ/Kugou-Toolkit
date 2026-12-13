const API_ROOT = "https://musicbrainz.org/ws/2";
let requestQueue = Promise.resolve();
let lastRequestAt = 0;

function rateLimitedFetch(url, options, fetchImpl = fetch) {
  const task = requestQueue.then(async () => {
    const waitMs = Math.max(0, 1100 - (Date.now() - lastRequestAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastRequestAt = Date.now();
    return fetchImpl(url, options);
  });
  requestQueue = task.catch(() => undefined);
  return task;
}

async function getJson(url, timeoutMs = 12000, fetchImpl = fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await rateLimitedFetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    }, fetchImpl);
    if (!response.ok) throw new Error("Music metadata service returned HTTP " + response.status + ".");
    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Genre lookup timed out. Try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase("en").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function getArtistNames(recording) {
  return (recording["artist-credit"] ?? []).flatMap((credit) => {
    if (typeof credit === "string") return [credit];
    return credit.name ? [credit.name] : [];
  });
}

export async function fetchMusicBrainzTags(track, options = {}) {
  if (!track || !track.title || !Array.isArray(track.artists) || !track.artists.length) {
    throw new TypeError("A track title and artist are required for genre lookup.");
  }
  const root = (options.apiRoot ?? API_ROOT).replace(/\/$/, "");
  const query = 'recording:"' + track.title.replace(/["\\]/g, " ") +
    '" AND artist:"' + track.artists[0].replace(/["\\]/g, " ") + '"';
  const searchUrl = root + "/recording/?" + new URLSearchParams({ query, fmt: "json", limit: "5" });
  const search = await getJson(searchUrl, options.timeoutMs, options.fetchImpl);
  const candidates = search.recordings ?? [];
  const exact = candidates.find((item) =>
    normalize(item.title) === normalize(track.title) &&
    normalize(getArtistNames(item).join(" ")) === normalize(track.artists.join(" "))
  ) ?? candidates[0];
  if (!exact?.id) return [];

  const lookupUrl = root + "/recording/" + encodeURIComponent(exact.id) + "?" +
    new URLSearchParams({ inc: "tags", fmt: "json" });
  const detail = await getJson(lookupUrl, options.timeoutMs, options.fetchImpl);
  return (detail.tags ?? [])
    .filter((tag) => tag.name)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .map((tag) => ({
      label: tag.name,
      source: "MusicBrainz",
      count: tag.count ?? 0,
      classification: "community-tag"
    }));
}


export async function fetchMusicBrainzDetails(track, options = {}) {
  if (!track || !track.title || !Array.isArray(track.artists) || !track.artists.length) {
    throw new TypeError("A track title and artist are required for release lookup.");
  }
  const root = (options.apiRoot ?? API_ROOT).replace(/\\/$/, "");
  const query = 'recording:"' + track.title.replace(/["\\\\]/g, " ") +
    '" AND artist:"' + track.artists[0].replace(/["\\\\]/g, " ") + '"';
  const searchUrl = root + "/recording/?" + new URLSearchParams({ query, fmt: "json", limit: "5" });
  const search = await getJson(searchUrl, options.timeoutMs, options.fetchImpl);
  const candidates = search.recordings ?? [];
  const exact = candidates.find((item) =>
    normalize(item.title) === normalize(track.title) &&
    normalize(getArtistNames(item).join(" ")) === normalize(track.artists.join(" "))
  ) ?? candidates[0];
  if (!exact?.id) return { title: track.title, artists: track.artists, releases: [] };

  const lookupUrl = root + "/recording/" + encodeURIComponent(exact.id) + "?" +
    new URLSearchParams({ inc: "releases+isrcs", fmt: "json" });
  const detail = await getJson(lookupUrl, options.timeoutMs, options.fetchImpl);
  const releases = (detail.releases ?? []).map((release) => ({
    title: release.title ?? "",
    date: release.date ?? "",
    country: release.country ?? "",
    trackCount: Number.isFinite(release["track-count"]) ? release["track-count"] : null,
    format: [...new Set((release.media ?? []).map((media) => media.format).filter(Boolean))].join(", ")
  })).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  return {
    recordingId: detail.id ?? exact.id,
    title: detail.title ?? exact.title ?? track.title,
    artists: getArtistNames(detail).length ? getArtistNames(detail) : track.artists,
    firstReleaseDate: detail["first-release-date"] ?? exact["first-release-date"] ?? releases.find((item) => item.date)?.date ?? "",
    isrcs: detail.isrcs ?? exact.isrcs ?? [],
    releases: releases.slice(0, 8)
  };
}
