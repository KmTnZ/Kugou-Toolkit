function safeText(value) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function valueFrom(object, keys) {
  for (const key of keys) {
    const value = object?.[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function unwrap(payload) {
  return payload?.body?.data ?? payload?.data ?? payload?.body ?? payload?.result ?? payload;
}

function rowsFrom(payload) {
  const data = unwrap(payload);
  const rows = data?.info ?? data?.lists ?? data?.list ?? data?.records ?? data?.items ?? data?.data ?? [];
  return Array.isArray(rows) ? rows : [];
}

function coverUrl(value) {
  let url = safeText(value).replace(/\{size\}/gi, "400").replace(/\{width\}/gi, "400").replace(/\{height\}/gi, "400");
  if (url.startsWith("//")) url = "https:" + url;
  if (url.startsWith("http://")) url = "https://" + url.slice(7);
  return /^https:\/\//i.test(url) ? url : "";
}

function artistsFrom(item) {
  const raw = valueFrom(item, ["artists", "authors", "singers", "singer"]);
  if (Array.isArray(raw)) {
    return raw.map((entry) => safeText(typeof entry === "object"
      ? valueFrom(entry, ["name", "singername", "author_name"])
      : entry)).filter(Boolean);
  }
  const value = safeText(valueFrom(item, ["SingerName", "singername", "singerName", "artist", "author_name"])) || safeText(raw);
  return value.split(/[&,，、/|]+/).map((name) => name.trim()).filter(Boolean);
}

function normalizeSong(item) {
  const title = safeText(valueFrom(item, ["SongName", "songname", "song_name", "filename", "FileName", "name"]));
  if (!title) return null;
  const hash = safeText(valueFrom(item, ["FileHash", "filehash", "hash", "Hash"]));
  const songId = safeText(valueFrom(item, ["Audioid", "audio_id", "songid", "SongID", "id"]));
  const albumId = safeText(valueFrom(item, ["AlbumID", "album_id", "albumid"]));
  const artistId = safeText(valueFrom(item, ["SingerId", "singerid", "singer_id", "author_id"]));
  const duration = Number(valueFrom(item, ["durationMs", "duration_ms", "timelength", "timeLength", "duration", "time"]));
  const durationMs = Number.isFinite(duration) && duration > 0 ? (duration > 10000 ? duration : duration * 1000) : null;
  const identifiers = [];
  if (/^[a-f\d]{32}$/i.test(hash)) identifiers.push({ provider: "kugou-hash", id: hash });
  if (songId) identifiers.push({ provider: "kugou-song-id", id: songId });
  if (albumId) identifiers.push({ provider: "kugou-album-id", id: albumId });
  if (artistId) identifiers.push({ provider: "kugou-artist-id", id: artistId });
  return {
    title,
    artists: artistsFrom(item),
    album: safeText(valueFrom(item, ["AlbumName", "album_name", "albumname", "album"])) || null,
    durationMs,
    coverUrl: coverUrl(valueFrom(item, ["Image", "img", "album_img", "albumImg", "cover", "coverUrl"])) || null,
    identifiers,
    producers: valueFrom(item, ["Composer", "composer", "producer", "producers"]) ?? [],
    genres: [],
    styleEvidence: [],
    provider: "kugou-api"
  };
}

function normalizeAlbum(item) {
  const id = safeText(valueFrom(item, ["albumid", "album_id", "AlbumID", "id"]));
  const name = safeText(valueFrom(item, ["albumname", "album_name", "AlbumName", "name"]));
  if (!id || !name) return null;
  return {
    id, name,
    artist: safeText(valueFrom(item, ["singername", "singer_name", "author_name", "artist", "authors"])),
    artistId: safeText(valueFrom(item, ["singerid", "singer_id", "author_id"])),
    coverUrl: coverUrl(valueFrom(item, ["imgurl", "img", "album_img", "cover", "coverUrl"])) || null,
    trackCount: Number(valueFrom(item, ["songcount", "song_count", "total", "trackCount"])) || null,
    releaseDate: safeText(valueFrom(item, ["publishtime", "publish_date", "publishTime", "publishdate"])) || null,
    provider: "kugou-api"
  };
}

function normalizeArtist(item) {
  const id = safeText(valueFrom(item, ["singerid", "SingerId", "singer_id", "author_id", "authorid", "AuthorId", "id"]));
  const name = safeText(valueFrom(item, ["singername", "SingerName", "singer_name", "author_name", "authorname", "AuthorName", "name"]));
  if (!id || !name) return null;
  return {
    id, name,
    avatarUrl: coverUrl(valueFrom(item, ["imgurl", "Imgurl", "ImgUrl", "sizable_avatar", "avatar", "pic", "portrait"])) || null,
    albumCount: Number(valueFrom(item, ["album_count", "albumcount", "albumCount"])) || null,
    songCount: Number(valueFrom(item, ["song_count", "songcount", "songCount"])) || null,
    provider: "kugou-api"
  };
}

function totalFrom(payload, itemCount) {
  const data = unwrap(payload);
  const total = Number(valueFrom(data, ["total", "total_count", "totalCount", "count", "totalnum"]));
  return Number.isFinite(total) && total >= 0 ? total : itemCount;
}

function validServiceUrl(value) {
  const raw = String(value ?? "").trim().replace(/\/$/, "");
  if (!raw) return "";
  let url;
  try { url = new URL(raw); }
  catch { throw new TypeError("Enter a valid API service URL."); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new TypeError("The API service URL must use HTTP(S) and cannot contain embedded credentials.");
  }
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "http:" && !localHost) {
    throw new TypeError("Remote API services must use HTTPS. HTTP is allowed for localhost only.");
  }
  return url.origin + url.pathname.replace(/\/$/, "");
}

export function createKugouApiService(options = {}) {
  const baseUrl = validServiceUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1000, Math.min(30000, Number(options.timeoutMs) || 9000));
  if (!baseUrl) throw new TypeError("An API service URL is required.");
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");

  async function request(path, params = {}, init = {}) {
    const url = new URL(baseUrl + path);
    const requestParams = { ...params };
    // KuGouMusicApi keeps its own login session; MGD's account state is separate.
    // The token is held in sessionStorage and sent only to the explicitly configured service.
    const authCookie = getApiAuthCookie(baseUrl);
    if (authCookie && !("cookie" in requestParams)) requestParams.cookie = authCookie;
    for (const [key, value] of Object.entries(requestParams)) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const externalSignal = init.signal;
    const abort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener("abort", abort, { once: true });
    }
    try {
      const response = await fetchImpl(url.toString(), {
        method: init.method || "GET",
        headers: { Accept: "application/json", ...(init.headers || {}) },
        body: init.body,
        credentials: "include",
        cache: "no-store",
        signal: controller.signal
      });
      const contentType = response.headers?.get?.("content-type") || "";
      const payload = contentType.includes("json")
        ? await response.json()
        : await response.text();
      if (!response.ok) {
        const message = typeof payload === "object"
          ? payload?.message || payload?.error || payload?.msg
          : payload;
        throw new Error(message || "Kugou API service returned HTTP " + response.status + ".");
      }
      const status = payload?.status ?? payload?.body?.status;
      const errorCode = payload?.error_code ?? payload?.errorCode ?? payload?.body?.error_code;
      if (status !== undefined && ![0, 1, 200].includes(Number(status))) {
        throw new Error(payload?.error || payload?.message || payload?.body?.error || "Kugou API service rejected the request.");
      }
      if (errorCode !== undefined && Number(errorCode) !== 0) {
        throw new Error(payload?.error || payload?.message || "Kugou API service reported an error (" + errorCode + ").");
      }
      return payload;
    } catch (error) {
      if (externalSignal?.aborted) throw new Error("Kugou API service request was cancelled.");
      if (controller.signal.aborted) throw new Error("Kugou API service timed out.");
      throw error;
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", abort);
    }
  }

  async function checkConnection() {
    const payload = await request("/search/hot");
    return { connected: true, payload };
  }

  async function search(query, type = "song", page = 1, options = {}) {
    const keyword = String(query ?? "").trim();
    if (!keyword) return { items: [], page: 1, pageSize: 20, total: 0, hasMore: false };
    const supported = ["song", "artist", "album"];
    if (!supported.includes(type)) throw new TypeError("Unsupported catalog search type.");
    const pageNumber = Math.max(1, Math.floor(Number(page) || 1));
    const pageSize = Math.min(50, Math.max(1, Math.floor(Number(options.pageSize) || 20)));
    const payload = await request("/search", {
      keywords: keyword, keyword, type: type === "artist" ? "author" : type,
      page: pageNumber, pagesize: pageSize
    }, { signal: options.signal });
    const normalize = type === "song" ? normalizeSong : type === "album" ? normalizeAlbum : normalizeArtist;
    const items = rowsFrom(payload).map(normalize).filter(Boolean);
    const total = totalFrom(payload, (pageNumber - 1) * pageSize + items.length);
    return {
      items, page: pageNumber, pageSize, total,
      hasMore: total > pageNumber * pageSize || items.length >= pageSize
    };
  }

  async function resolvePlayUrl(track, quality = 128) {
    const hash = track?.identifiers?.find((entry) => entry.provider === "kugou-hash")?.id;
    if (!hash) throw new Error("A Kugou file hash is required to resolve playback.");
    const albumId = track?.identifiers?.find((entry) => entry.provider === "kugou-album-id")?.id;
    const payload = await request("/song/url", { hash, album_id: albumId, quality });
    const candidates = [];
    const visit = (value, depth = 0) => {
      if (depth > 5 || value === null || value === undefined) return;
      if (typeof value === "string") {
        if (/^https?:\/\//i.test(value)) candidates.push(value);
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item) => visit(item, depth + 1));
        return;
      }
      if (typeof value === "object") {
        for (const [key, item] of Object.entries(value)) {
          if (/^(url|play_url|playurl|backup_url|audio_url)$/i.test(key)) visit(item, depth + 1);
          else if (["data", "body", "info", "urls", "url_list", "file"].includes(key.toLowerCase())) visit(item, depth + 1);
        }
      }
    };
    visit(payload);
    const result = candidates.find((candidate) => /^https:\/\//i.test(candidate)) || candidates[0];
    if (!result) throw new Error("The Kugou API service did not return a playable audio URL.");
    return result;
  }

  return Object.freeze({ baseUrl, request, checkConnection, search, resolvePlayUrl });
}


const API_AUTH_STORAGE_KEY = "kugou-toolkit-api-auth-session-v1";
function getApiAuth() {
  try {
    const raw = globalThis.sessionStorage?.getItem(API_AUTH_STORAGE_KEY);
    const value = raw ? JSON.parse(raw) : null;
    return value && typeof value.token === "string" && value.token && typeof value.userid === "string" && value.userid
      ? value : null;
  } catch { return null; }
}
function getApiAuthCookie(serviceUrl) {
  const auth = getApiAuth();
  if (!auth || auth.serviceUrl !== serviceUrl) return "";
  return "token=" + auth.token + ";userid=" + auth.userid;
}
function apiData(payload) {
  return payload?.data ?? payload?.body?.data ?? payload?.body ?? payload?.result ?? payload;
}
function findValue(value, keys, depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return "";
  for (const key of keys) {
    const found = value[key];
    if (typeof found === "string" || typeof found === "number") {
      const text = String(found).trim();
      if (text) return text;
    }
  }
  for (const child of Object.values(value)) {
    const found = findValue(child, keys, depth + 1);
    if (found) return found;
  }
  return "";
}
function loginMessage(payload) {
  return safeText(payload?.msg || payload?.message || payload?.error || payload?.body?.msg || payload?.body?.message);
}
async function createQrLogin(service) {
  const stamp = Date.now();
  const keyPayload = await service.request("/login/qr/key", { timestamp: stamp });
  const key = findValue(apiData(keyPayload), ["key", "qrkey", "qr_key"]);
  if (!key) throw new Error(loginMessage(keyPayload) || "The API did not return a QR login key.");
  const qrPayload = await service.request("/login/qr/create", { key, qrimg: 1, timestamp: Date.now() });
  const data = apiData(qrPayload);
  const image = findValue(data, ["qrimg", "qrcode_img", "qr_image", "base64", "img"]);
  const qrText = findValue(data, ["qrcode", "url", "qr_url", "qrdata", "qr_data"]);
  let imageUrl = "";
  if (image) imageUrl = image.startsWith("data:") ? image : "data:image/png;base64," + image.replace(/^data:image\/[^;]+;base64,/i, "");
  else if (/^https?:\/\//i.test(qrText)) imageUrl = qrText;
  if (!imageUrl) throw new Error("The API did not return a usable QR code image.");
  return { key, imageUrl };
}
async function pollQrLogin(service, key) {
  const payload = await service.request("/login/qr/check", { key, timestamp: Date.now() });
  const data = apiData(payload);
  const code = Number(findValue(data, ["status", "code", "qr_status"]) || findValue(payload, ["status"]));
  if (code === 4) {
    const token = findValue(data, ["token", "clienttoken", "client_token"]);
    const userid = findValue(data, ["userid", "user_id", "kugou_id", "kugouid"]);
    if (!token || !userid) throw new Error("QR authorization succeeded, but the API did not return both token and user ID.");
    const auth = { token, userid, serviceUrl: service.baseUrl, savedAt: Date.now() };
    globalThis.sessionStorage?.setItem(API_AUTH_STORAGE_KEY, JSON.stringify(auth));
    return { state: "success", auth };
  }
  if (code === 0 || code === -1 || /expired/i.test(loginMessage(payload))) return { state: "expired" };
  if (code === 2) return { state: "confirm" };
  if (code === 1 || code === 3 || code === 5) return { state: "waiting" };
  const token = findValue(data, ["token", "clienttoken", "client_token"]);
  const userid = findValue(data, ["userid", "user_id", "kugou_id", "kugouid"]);
  if (token && userid) {
    const auth = { token, userid, serviceUrl: service.baseUrl, savedAt: Date.now() };
    globalThis.sessionStorage?.setItem(API_AUTH_STORAGE_KEY, JSON.stringify(auth));
    return { state: "success", auth };
  }
  return { state: "waiting" };
}
function mountApiLoginPanel() {
  const row = document.querySelector(".setting-row-api");
  if (!row || row.querySelector(".api-login-panel")) return;
  const controls = row.querySelector(".api-service-controls");
  if (!controls) return;
  const panel = document.createElement("section");
  panel.className = "api-login-panel";
  panel.innerHTML = '<div class="api-login-heading"><strong>KuGouMusicApi account</strong><span class="api-login-badge" data-api-login-state>Not signed in</span></div><p class="api-login-help">This login belongs to the API service and is separate from MGD. Scan with the Kugou app to authorize this client.</p><div class="api-login-actions"><button class="button button-primary" type="button" data-api-login-start>QR code login</button><button class="button button-quiet" type="button" data-api-login-logout hidden>Sign out</button></div><div class="api-login-qr" data-api-login-qr hidden><img alt="Kugou account login QR code"><p data-api-login-message role="status" aria-live="polite"></p></div>';
  controls.append(panel);
  const stateLabel = panel.querySelector("[data-api-login-state]");
  const startButton = panel.querySelector("[data-api-login-start]");
  const logoutButton = panel.querySelector("[data-api-login-logout]");
  const qrBox = panel.querySelector("[data-api-login-qr]");
  const qrImage = qrBox.querySelector("img");
  const message = panel.querySelector("[data-api-login-message]");
  let pollTimer = 0;
  let active = false;
  const serviceForPanel = () => {
    const input = document.querySelector("#setting-kugou-api-url");
    const value = input?.value?.trim() || "";
    if (!value) throw new Error("Save the API service URL before signing in.");
    return createKugouApiService({ baseUrl: value, timeoutMs: 15000 });
  };
  const refresh = () => {
    const auth = getApiAuth();
    let matchesService = false;
    try { matchesService = Boolean(auth && auth.serviceUrl === validServiceUrl(document.querySelector("#setting-kugou-api-url")?.value || "")); } catch {}
    stateLabel.textContent = matchesService ? "Signed in · " + auth.userid : auth ? "Signed in to another API" : "Not signed in";
    stateLabel.dataset.signedIn = matchesService ? "true" : "false";
    logoutButton.hidden = !auth;
    startButton.textContent = matchesService ? "Refresh QR login" : "QR code login";
  };
  const stopPolling = () => { if (pollTimer) clearTimeout(pollTimer); pollTimer = 0; active = false; };
  const poll = async (service, key) => {
    if (!active) return;
    try {
      const result = await pollQrLogin(service, key);
      if (result.state === "success") {
        stopPolling(); message.textContent = "Login successful. API account is ready."; refresh(); return;
      }
      if (result.state === "expired") {
        stopPolling(); message.textContent = "QR code expired. Generate a new one to continue."; return;
      }
      message.textContent = result.state === "confirm" ? "Scanned. Confirm the login on your phone…" : "Waiting for scan…";
    } catch (error) {
      stopPolling(); message.textContent = error.message || "Could not check login status."; return;
    }
    pollTimer = setTimeout(() => void poll(service, key), 1800);
  };
  startButton.addEventListener("click", async () => {
    stopPolling();
    startButton.disabled = true;
    message.textContent = "Generating QR code…";
    qrBox.hidden = false;
    try {
      const service = serviceForPanel();
      const qr = await createQrLogin(service);
      qrImage.src = qr.imageUrl;
      message.textContent = "Open Kugou and scan this code.";
      active = true;
      pollTimer = setTimeout(() => void poll(service, qr.key), 1200);
    } catch (error) {
      message.textContent = error.message || "Could not start QR login.";
    } finally { startButton.disabled = false; }
  });
  logoutButton.addEventListener("click", () => {
    stopPolling();
    try { globalThis.sessionStorage?.removeItem(API_AUTH_STORAGE_KEY); } catch {}
    qrBox.hidden = true;
    message.textContent = "Signed out from the API service.";
    refresh();
  });
  window.addEventListener("pagehide", stopPolling, { once: true });
  refresh();
}
if (typeof document !== "undefined") {
  const observeSettings = () => mountApiLoginPanel();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observeSettings, { once: true });
  else observeSettings();
  if (typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(observeSettings);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
