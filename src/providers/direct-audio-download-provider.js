const FORMATS = new Set(["aac", "flac", "m4a", "mp3", "ogg", "opus", "wav"]);
const MIME_TYPES = {
  aac: "audio/aac", flac: "audio/flac", m4a: "audio/mp4",
  mp3: "audio/mpeg", ogg: "audio/ogg", opus: "audio/opus", wav: "audio/wav"
};

/**
 * Exposes a direct audio URL supplied by the user. This deliberately does not
 * resolve platform pages, manufacture signatures, or turn web pages into audio.
 * The user must confirm that the direct file URL is one they are allowed to save.
 */
export function createDirectAudioUrlProvider() {
  return Object.freeze({
    async getDownloadOptions(track, { sourceUrl = "", userConfirmed = false } = {}) {
      const raw = String(sourceUrl).trim();
      if (!raw || !userConfirmed) return [];
      let url;
      try { url = new URL(raw); }
      catch { throw new TypeError("Paste a valid direct audio-file URL."); }
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new TypeError("The direct audio URL must use HTTPS and cannot contain embedded credentials.");
      }
      const match = url.pathname.toLowerCase().match(/\.([a-z0-9]+)$/);
      const format = match?.[1];
      if (!FORMATS.has(format)) {
        throw new TypeError("The URL must point directly to an audio file with a supported extension.");
      }
      return [{
        id: "user-direct-audio",
        label: "Direct audio file",
        format,
        codec: format.toUpperCase(),
        mimeType: MIME_TYPES[format],
        sourceId: "user-provided-direct-url",
        sourceLabel: "User-provided direct audio URL",
        authorization: "authorized",
        url: url.href
      }];
    }
  });
}
