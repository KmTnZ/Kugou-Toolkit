function encodePath(value) {
  return encodeURIComponent(String(value).trim());
}

export async function fetchLyrics(track, options = {}) {
  if (!track || typeof track.title !== "string" || !track.title.trim()) {
    throw new TypeError("A track title is required to look up lyrics.");
  }
  const artist = Array.isArray(track.artists) ? track.artists[0] : "";
  if (!artist) throw new TypeError("An artist name is required to look up lyrics.");

  const baseUrl = options.baseUrl ?? "https://api.lyrics.ovh/v1";
  const fetcher = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 12000);
  try {
    const response = await fetcher(
      baseUrl.replace(/\/$/, "") + "/" + encodePath(artist) + "/" + encodePath(track.title),
      { method: "GET", headers: { Accept: "application/json" }, signal: controller.signal }
    );
    if (response.status === 404) return { text: "", source: "lyrics.ovh", status: "not-found" };
    if (!response.ok) throw new Error("Lyrics service returned HTTP " + response.status + ".");
    const payload = await response.json();
    if (typeof payload.lyrics !== "string") throw new Error("Lyrics service returned an unexpected response.");
    return { text: payload.lyrics, source: "lyrics.ovh", status: payload.lyrics ? "found" : "not-found" };
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Lyrics lookup timed out. Try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
