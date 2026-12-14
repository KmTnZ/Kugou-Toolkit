const API_ROOT = "https://mobilecdn.kugou.com/api/v3";
const SEARCH_ROOT = "https://msearchretry.kugou.com/api/v3";
const SEARCH_FALLBACK_ROOT = "https://msearch.kugou.com/api/v3";
const MUSICBRAINZ_ROOT = "https://musicbrainz.org/ws/2";
const DEFAULT_PAGE_SIZE = 20;

function text(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  return "";
}
function first(object, keys) {
  for (const key of keys) {
    const value = object?.[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}
function cover(value) {
  let url = text(value).replace(/\{size\}/gi, "400").replace(/\{width\}/gi, "400").replace(/\{height\}/gi, "400");
  if (url.startsWith("//")) url = "https:" + url;
  if (url.startsWith("http://")) url = "https://" + url.slice(7);
  return /^https:\/\//i.test(url) ? url : "";
}
function durationMs(item) {
  const direct = Number(first(item, ["durationMs", "duration_ms", "timelength", "timeLength"]));
  if (Number.isFinite(direct) && direct > 0) return direct > 10000 ? direct : direct * 1000;
  const seconds = Number(first(item, ["duration", "time", "timelen"]));
  return Number.isFinite(seconds) && seconds > 0 ? (seconds > 10000 ? seconds : seconds * 1000) : null;
}
function rowsFrom(payload) {
  const data = payload?.data ?? payload?.result ?? payload;
  const rows = data?.info ?? data?.lists ?? data?.list ?? data?.records ?? [];
  return Array.isArray(rows) ? rows : [];
}
function totalFrom(payload) {
  const data = payload?.data ?? payload?.result ?? payload;
  const total = Number(first(data, ["total", "total_count", "totalCount", "count"]));
  return Number.isFinite(total) && total >= 0 ? total : null;
}
function ensureStatus(payload) {
  if (!payload || (payload.status !== undefined && Number(payload.status) !== 1 && Number(payload.status) !== 200) ||
      (payload.success === false) || payload.error_code && Number(payload.error_code) !== 0) {
    throw new Error(text(payload?.error) || text(payload?.message) || "Kugou catalog search returned an invalid response.");
  }
}

async function requestJson(url, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const externalSignal = options.signal;
  const urls = [url, ...(options.fallbackUrls ?? [])].filter((value, index, list) => value && list.indexOf(value) === index);
  let lastError = null;
  let sawTimeout = false;

  for (const candidateUrl of urls) {
    if (externalSignal?.aborted) throw new Error("Music search was cancelled. Please try again.");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 7000);
    const abort = () => controller.abort();
    if (externalSignal) externalSignal.addEventListener("abort", abort, { once: true });
    try {
      const response = await fetchImpl(candidateUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Music catalog returned HTTP " + response.status + ".");
      const payload = await response.json();
      ensureStatus(payload);
      return payload;
    } catch (error) {
      if (externalSignal?.aborted) throw new Error("Music search was cancelled. Please try again.");
      if (controller.signal.aborted) sawTimeout = true;
      lastError = error;
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abort);
    }
  }

  if (sawTimeout) {
    const detail = lastError?.message ? " Last error: " + lastError.message : "";
    throw new Error("Kugou search endpoints did not respond in time." + detail);
  }
  throw lastError ?? new Error("Music catalog request failed.");
}
function normalizeSong(item) {
  const title = text(first(item, ["SongName", "songname", "song_name", "filename", "FileName", "name"]));
  if (!title) return null;
  const rawArtists = first(item, ["artists", "authors", "singers", "singer"]);
  const artistText = text(first(item, ["SingerName", "singername", "singerName", "artist", "author_name"])) || text(rawArtists);
  const artists = Array.isArray(rawArtists)
    ? rawArtists.map((artist) => text(typeof artist === "object" ? first(artist, ["name", "singername", "author_name"]) : artist)).filter(Boolean)
    : artistText.split(/[&,，、/|]+/).map((name) => name.trim()).filter(Boolean);
  const hash = text(first(item, ["FileHash", "filehash", "hash", "Hash"]));
  const songId = text(first(item, ["Audioid", "audio_id", "songid", "SongID", "id"]));
  const albumId = text(first(item, ["AlbumID", "album_id", "albumid"]));
  const artistId = text(first(item, ["SingerId", "singerid", "singer_id", "author_id"]));
  const identifiers = [];
  if (/^[a-f\d]{32}$/i.test(hash)) identifiers.push({ provider: "kugou-hash", id: hash });
  if (songId) identifiers.push({ provider: "kugou-song-id", id: songId });
  if (albumId) identifiers.push({ provider: "kugou-album-id", id: albumId });
  if (artistId) identifiers.push({ provider: "kugou-artist-id", id: artistId });
  return {
    title,
    artists,
    album: text(first(item, ["AlbumName", "album_name", "albumname", "album"])) || null,
    durationMs: durationMs(item),
    coverUrl: cover(first(item, ["Image", "img", "album_img", "albumImg", "cover", "coverUrl"])) || null,
    identifiers,
    producers: first(item, ["Composer", "composer", "producer", "producers"]) ?? [],
    genres: [],
    styleEvidence: []
  };
}

function normalizeAlbum(item) {
  const id = text(first(item, ["albumid", "album_id", "AlbumID", "id"]));
  const name = text(first(item, ["albumname", "album_name", "AlbumName", "name"]));
  if (!id || !name) return null;
  return {
    id,
    name,
    artist: text(first(item, ["singername", "singer_name", "author_name", "artist", "authors"])),
    artistId: text(first(item, ["singerid", "singer_id", "author_id"])),
    coverUrl: cover(first(item, ["imgurl", "img", "album_img", "cover", "coverUrl"])) || null,
    trackCount: Number(first(item, ["songcount", "song_count", "total", "trackCount"])) || null,
    releaseDate: text(first(item, ["publishtime", "publish_date", "publishTime", "publishdate"])) || null,
    provider: "kugou"
  };
}

function normalizeArtist(item) {
  const id = text(first(item, ["singerid", "SingerId", "singer_id", "author_id", "authorid", "AuthorId", "id"]));
  const name = text(first(item, ["singername", "SingerName", "singer_name", "author_name", "authorname", "AuthorName", "name"]));
  if (!id || !name) return null;
  return {
    id,
    name,
    avatarUrl: cover(first(item, ["imgurl", "Imgurl", "ImgUrl", "sizable_avatar", "avatar", "pic", "portrait"])) || null,
    albumCount: Number(first(item, ["album_count", "albumcount", "albumCount"])) || null,
    songCount: Number(first(item, ["song_count", "songcount", "songCount"])) || null,
    provider: "kugou"
  };
}

function makeSearchUrl(root, path, query, page, pageSize) {
  const url = new URL(root + path);
  url.searchParams.set("keyword", query);
  url.searchParams.set("page", String(page));
  url.searchParams.set("pagesize", String(pageSize));
  url.searchParams.set("version", "9108");
  url.searchParams.set("plat", "0");
  url.searchParams.set("with_res_tag", "1");
  if (path.endsWith("/song")) {
    url.searchParams.set("format", "json");
    url.searchParams.set("showtype", "1");
  } else {
    url.searchParams.set("highlight", "em");
    url.searchParams.set("sver", "2");
  }
  return url.toString();
}

async function searchKugou(query, type, page, pageSize, options) {
  const roots = type === "song"
    ? ["https://msearchretry.kugou.com/api/v3", API_ROOT]
    : [SEARCH_ROOT, SEARCH_FALLBACK_ROOT];
  const path = type === "song" ? "/search/song" : type === "album" ? "/search/album" : "/search/author";
  const urls = roots.map((root) => makeSearchUrl(root, path, query, page, pageSize));
  const payload = await requestJson(urls[0], {
    ...options,
    fallbackUrls: [...urls.slice(1), ...(options.fallbackUrls ?? [])]
  });
  const rows = rowsFrom(payload);
  const items = rows.map(type === "song" ? normalizeSong : type === "album" ? normalizeAlbum : normalizeArtist).filter(Boolean);
  const reportedTotal = totalFrom(payload);
  const total = reportedTotal ?? ((page - 1) * pageSize + rows.length);
  return { items, page, pageSize, total, hasMore: reportedTotal === null ? rows.length >= pageSize : page * pageSize < reportedTotal };
}
async function searchMusicBrainzArtists(query, page, pageSize, options = {}) {
  const url = new URL(MUSICBRAINZ_ROOT + "/artist/");
  url.searchParams.set("query", 'artist:"' + query.replace(/["\\]/g, " ") + '"');
  url.searchParams.set("fmt", "json");
  url.searchParams.set("limit", String(pageSize));
  url.searchParams.set("offset", String((page - 1) * pageSize));
  const payload = await requestJson(url.toString(), options);
  const items = (payload.artists ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    disambiguation: item.disambiguation || "",
    area: item.area?.name || item["begin-area"]?.name || "",
    avatarUrl: null,
    provider: "musicbrainz"
  }));
  const total = Number(payload.count) || items.length;
  return { items, page, pageSize, total, hasMore: (page - 1) * pageSize + items.length < total };
}

export async function searchKugouCatalog(query, type = "song", page = 1, options = {}) {
  const keyword = String(query ?? "").trim();
  if (!keyword) return { items: [], page: 1, pageSize: DEFAULT_PAGE_SIZE, total: 0, hasMore: false };
  if (!["song", "artist", "album"].includes(type)) throw new TypeError("Unsupported catalog search type.");
  if (keyword.length > 100) throw new TypeError("Search text is too long.");
  const pageNumber = Math.max(1, Math.floor(Number(page) || 1));
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(options.pageSize) || DEFAULT_PAGE_SIZE)));
  if (type === "artist") {
    // Try Kugou's native artist route and song-derived artist metadata concurrently.
    // This avoids serially waiting through multiple 12-second timeouts for every "All" search.
    const [artistResult, songResult] = await Promise.allSettled([
      searchKugou(keyword, "artist", pageNumber, pageSize, options),
      searchKugou(keyword, "song", pageNumber, pageSize, options)
    ]);
    if (artistResult.status === "fulfilled" && (artistResult.value.items.length || pageNumber > 1)) {
      return artistResult.value;
    }

    if (songResult.status === "fulfilled" && songResult.value.items.length) {
      const artists = new Map();
      for (const song of songResult.value.items) {
        const id = song.identifiers.find((identifier) => identifier.provider === "kugou-artist-id")?.id;
        for (const name of song.artists) {
          const key = id || name.toLocaleLowerCase();
          if (!artists.has(key)) {
            artists.set(key, {
              id: id || "",
              name,
              avatarUrl: song.coverUrl || null,
              songCount: null,
              provider: "kugou"
            });
          }
        }
      }
      if (artists.size) {
        const items = [...artists.values()].slice(0, pageSize);
        return {
          items, page: pageNumber, pageSize,
          total: songResult.value.total,
          hasMore: songResult.value.hasMore
        };
      }
    }

    if (options.signal?.aborted) throw new Error("Music search was cancelled. Please try again.");
    return searchMusicBrainzArtists(keyword, pageNumber, pageSize, options);
  }
  return searchKugou(keyword, type, pageNumber, pageSize, options);
}

export async function fetchKugouAlbum(albumId, page = 1, options = {}) {
  const id = String(albumId ?? "").trim();
  if (!id) throw new TypeError("An album ID is required.");
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(options.pageSize) || 30)));
  const url = new URL(API_ROOT + "/album/song");
  url.search = new URLSearchParams({
    version: "9108", albumid: id, plat: "0", pagesize: String(pageSize),
    area_code: "1", page: String(Math.max(1, Math.floor(Number(page) || 1))), with_res_tag: "1"
  }).toString();
  const payload = await requestJson(url.toString(), options);
  const rows = rowsFrom(payload);
  const items = rows.map(normalizeSong).filter(Boolean).map((track) => ({
    ...track,
    identifiers: [...track.identifiers, { provider: "kugou-album-id", id }]
  }));
  const reportedTotal = totalFrom(payload);
  const total = reportedTotal ?? ((page - 1) * pageSize + rows.length);
  return { items, page, pageSize, total, hasMore: rows.length >= pageSize && (reportedTotal === null || page * pageSize < reportedTotal) };
}

export async function fetchKugouArtist(artistId, options = {}) {
  const id = String(artistId ?? "").trim();
  if (!id) throw new TypeError("An artist ID is required.");
  const url = new URL(API_ROOT + "/singer/info");
  url.search = new URLSearchParams({ singerid: id, with_res_tag: "1" }).toString();
  const payload = await requestJson(url.toString(), options);
  let data = payload.data ?? payload.result ?? {};
  if (Array.isArray(data)) data = data[0] ?? {};
  if (data?.info) data = Array.isArray(data.info) ? (data.info[0] ?? {}) : data.info;
  return normalizeArtist(data) ?? { id, name: text(first(data, ["singername", "singer_name", "author_name", "name"])) || "Artist" };
}

export async function fetchKugouArtistAlbums(artistId, page = 1, options = {}) {
  const id = String(artistId ?? "").trim();
  if (!id) throw new TypeError("An artist ID is required.");
  const url = new URL(API_ROOT + "/singer/album");
  url.search = new URLSearchParams({
    version: "9108", plat: "0", pagesize: "20", singerid: id,
    category: "1", area_code: "1", page: String(Math.max(1, Math.floor(Number(page) || 1))),
    show_album_tag: "0"
  }).toString();
  const payload = await requestJson(url.toString(), options);
  const rows = rowsFrom(payload);
  const items = rows.map(normalizeAlbum).filter(Boolean);
  const reportedTotal = totalFrom(payload);
  const total = reportedTotal ?? ((page - 1) * 20 + rows.length);
  return { items, page, pageSize: 20, total, hasMore: reportedTotal === null ? rows.length >= 20 : page * 20 < reportedTotal };
}

export async function fetchKugouArtistSongs(artistId, page = 1, options = {}) {
  const id = String(artistId ?? "").trim();
  if (!id) throw new TypeError("An artist ID is required.");
  const url = new URL(API_ROOT + "/singer/song");
  url.search = new URLSearchParams({
    sorttype: "2", version: "9108", identity: "3", plat: "0", pagesize: "30",
    singerid: id, area_code: "1", page: String(Math.max(1, Math.floor(Number(page) || 1))),
    with_res_tag: "1"
  }).toString();
  const payload = await requestJson(url.toString(), options);
  const rows = rowsFrom(payload);
  const items = rows.map(normalizeSong).filter(Boolean).map((track) => ({
    ...track,
    identifiers: [...track.identifiers, { provider: "kugou-artist-id", id }]
  }));
  const reportedTotal = totalFrom(payload);
  const total = reportedTotal ?? ((page - 1) * 30 + rows.length);
  return { items, page, pageSize: 30, total, hasMore: reportedTotal === null ? rows.length >= 30 : page * 30 < reportedTotal };
}
