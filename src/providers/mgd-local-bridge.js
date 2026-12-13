const DEFAULT_BRIDGE_URL = "http://127.0.0.1:8765";

export function createMgdLocalBridge(options = {}) {
  const baseUrl = String(options.baseUrl || DEFAULT_BRIDGE_URL).replace(/\/$/, "");

  async function request(path, init = {}) {
    let response;
    try {
      response = await fetch(baseUrl + path, {
        ...init,
        headers: {
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...(init.headers || {})
        },
        cache: "no-store"
      });
    } catch {
      throw new Error("Cannot reach the local mgd bridge. Start it in Termux, then retry.");
    }

    const contentType = response.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await response.json().catch(() => ({}))
      : {};

    if (!response.ok) {
      throw new Error(payload.error || "Local mgd bridge request failed (" + response.status + ").");
    }
    return payload;
  }

  return Object.freeze({
    async health() {
      return request("/api/health");
    },
    async startLogin() {
      return request("/api/auth/start", { method: "POST" });
    },
    async loginStatus(id) {
      return request("/api/auth/" + encodeURIComponent(id) + "/status");
    },
    qrUrl(id) {
      return baseUrl + "/api/auth/" + encodeURIComponent(id) + "/qr";
    },
    async cancelLogin(id) {
      return request("/api/auth/" + encodeURIComponent(id), { method: "DELETE" });
    },
    async startDownload(track, selection) {
      return request("/api/downloads", {
        method: "POST",
        body: JSON.stringify({
          title: track.title,
          artists: track.artists,
          album: track.album || "",
          durationMs: Number(track.durationMs) || 0,
          quality: selection.quality,
          format: selection.format
        })
      });
    },
    async downloadStatus(id) {
      return request("/api/downloads/" + encodeURIComponent(id));
    },
    async cancelDownload(id) {
      return request("/api/downloads/" + encodeURIComponent(id), { method: "DELETE" });
    },
    saveFile(id) {
      const link = document.createElement("a");
      link.href = baseUrl + "/api/downloads/" + encodeURIComponent(id) + "/file";
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
    }
  });
}
