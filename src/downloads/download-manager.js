const ALLOWED_FORMATS = new Set(["aac", "flac", "m4a", "mp3", "ogg", "opus", "wav"]);
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError("Download option " + field + " must be a non-empty string.");
  }
  return value.trim();
}

function optionalPositiveNumber(value, field) {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new TypeError("Download option " + field + " must be a positive number.");
  }
  return number;
}

export function normalizeDownloadOption(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("A download option must be an object.");
  }
  if (input.authorization !== "authorized") {
    throw new Error("This audio variant is not marked as an authorized download.");
  }

  const id = requiredText(input.id, "id");
  const label = requiredText(input.label, "label");
  const format = requiredText(input.format, "format").toLowerCase().replace(/^\./, "");
  if (!ALLOWED_FORMATS.has(format)) throw new TypeError("Unsupported audio format: " + format + ".");

  let url;
  try {
    url = new URL(requiredText(input.url, "url"));
  } catch {
    throw new TypeError("Download URL must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:") throw new TypeError("Download URL must use HTTPS.");

  return Object.freeze({
    id,
    label,
    format,
    codec: typeof input.codec === "string" ? input.codec.trim() : "",
    bitrateKbps: optionalPositiveNumber(input.bitrateKbps, "bitrateKbps"),
    sampleRateHz: optionalPositiveNumber(input.sampleRateHz, "sampleRateHz"),
    bitDepth: optionalPositiveNumber(input.bitDepth, "bitDepth"),
    sizeBytes: optionalPositiveNumber(input.sizeBytes, "sizeBytes"),
    mimeType: typeof input.mimeType === "string" ? input.mimeType.trim().toLowerCase() : "",
    sourceId: requiredText(input.sourceId, "sourceId"),
    sourceLabel: requiredText(input.sourceLabel, "sourceLabel"),
    authorization: "authorized",
    url: url.href
  });
}

export function sanitizeAudioFileName(value, format) {
  const stem = String(value ?? "audio")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 120) || "audio";
  const extension = String(format ?? "mp3").toLowerCase().replace(/^\./, "");
  if (!ALLOWED_FORMATS.has(extension)) throw new TypeError("Unsupported audio format: " + extension + ".");
  return stem + "." + extension;
}

function defaultSaveFile(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
}

function snapshot(task) {
  return Object.freeze({
    id: task.id,
    title: task.title,
    filename: task.filename,
    sourceLabel: task.option.sourceLabel,
    qualityLabel: task.option.label,
    format: task.option.format,
    status: task.status,
    loadedBytes: task.loadedBytes,
    totalBytes: task.totalBytes,
    progress: task.totalBytes > 0 ? Math.min(100, task.loadedBytes / task.totalBytes * 100) : null,
    error: task.error
  });
}

function emit(task, callback) {
  const value = snapshot(task);
  try { callback?.(value); } catch {}
  return value;
}

function isAudioResponse(response) {
  const type = (response.headers?.get?.("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return !type || type.startsWith("audio/") || type === "application/octet-stream" ||
    type === "binary/octet-stream" || type === "application/ogg";
}

export function createDownloadManager({
  provider = null,
  fetchImpl = globalThis.fetch,
  saveFile = defaultSaveFile,
  maxBytes = DEFAULT_MAX_BYTES
} = {}) {
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");
  if (typeof saveFile !== "function") throw new TypeError("A file saver is required.");
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) throw new TypeError("maxBytes must be positive.");

  const tasks = new Map();
  let sequence = 0;

  async function getOptions(track, context = {}) {
    if (!provider || typeof provider.getDownloadOptions !== "function") return [];
    const options = await provider.getDownloadOptions(track, context);
    if (!Array.isArray(options)) throw new TypeError("The download provider must return an array of options.");
    return options.map(normalizeDownloadOption);
  }

  function start(track, optionInput, { onUpdate } = {}) {
    const option = normalizeDownloadOption(optionInput);
    const title = String(track?.title ?? "audio").trim() || "audio";
    const artists = Array.isArray(track?.artists) ? track.artists.filter(Boolean).join(", ") : "";
    const filename = sanitizeAudioFileName(artists ? artists + " - " + title : title, option.format);
    const id = "download-" + (++sequence);
    const controller = new AbortController();
    const task = {
      id, track, option, title, filename, controller, status: "downloading",
      loadedBytes: 0, totalBytes: option.sizeBytes ?? 0, error: ""
    };
    tasks.set(id, task);
    emit(task, onUpdate);

    const promise = (async () => {
      try {
        let chunks = [];
        let loaded = 0;
        let lastDownloadError = null;
        let completedResponse = false;

        // Mirror the resilient downloader pattern: retry interrupted transfers and
        // continue from the bytes already received when the server supports Range.
        for (let attempt = 0; attempt <= 3; attempt += 1) {
          if (controller.signal.aborted) throw new DOMException("Download cancelled.", "AbortError");
          const headers = { Accept: option.mimeType || "audio/*, application/octet-stream" };
          if (loaded > 0) headers.Range = "bytes=" + loaded + "-";

          try {
            const response = await fetchImpl(option.url, {
              method: "GET",
              headers,
              credentials: "omit",
              cache: "no-store",
              signal: controller.signal
            });
            if (controller.signal.aborted) throw new DOMException("Download cancelled.", "AbortError");
            if (!response.ok && response.status !== 206) {
              throw new Error("Audio source returned HTTP " + response.status + ".");
            }
            if (!isAudioResponse(response)) throw new Error("The source did not return an audio file.");

            const contentRange = response.headers?.get?.("content-range") ?? "";
            if (response.status === 206) {
              const rangeMatch = contentRange.match(/^bytes (\\d+)-(\\d+)\\/(\\d+|\\*)$/i);
              if (!rangeMatch || Number(rangeMatch[1]) !== loaded) {
                throw new Error("The audio source returned an invalid partial response.");
              }
              if (rangeMatch[3] !== "*") task.totalBytes = Number(rangeMatch[3]);
            } else if (loaded > 0) {
              // The server ignored Range. Restart cleanly rather than joining a
              // full response to the already-buffered prefix.
              chunks = [];
              loaded = 0;
              task.loadedBytes = 0;
            }

            const declaredLength = Number(response.headers?.get?.("content-length") ?? 0);
            if (response.status !== 206 && Number.isFinite(declaredLength) && declaredLength > 0) {
              task.totalBytes = declaredLength;
            }
            if (task.totalBytes > maxBytes) throw new Error("This audio file exceeds the browser download size limit.");

            if (response.body?.getReader) {
              const reader = response.body.getReader();
              try {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  if (controller.signal.aborted) throw new DOMException("Download cancelled.", "AbortError");
                  loaded += value.byteLength;
                  if (loaded > maxBytes) {
                    await reader.cancel();
                    throw new Error("This audio file exceeds the browser download size limit.");
                  }
                  chunks.push(value);
                  task.loadedBytes = loaded;
                  emit(task, onUpdate);
                }
              } finally {
                reader.releaseLock?.();
              }
            } else {
              const data = new Uint8Array(await response.arrayBuffer());
              loaded += data.byteLength;
              if (loaded > maxBytes) throw new Error("This audio file exceeds the browser download size limit.");
              chunks.push(data);
              task.loadedBytes = loaded;
              emit(task, onUpdate);
            }

            if (loaded <= 0) throw new Error("The audio source returned an empty file.");
            if (task.totalBytes > 0 && loaded !== task.totalBytes) {
              throw new Error("The audio file was incomplete (" + loaded + " of " + task.totalBytes + " bytes).");
            }
            completedResponse = true;
            break;
          } catch (error) {
            if (controller.signal.aborted || error?.name === "AbortError") throw error;
            lastDownloadError = error;
            const retryable = attempt < 3 &&
              (error instanceof TypeError || /network|fetch|incomplete|unexpected|timeout|connection/i.test(String(error?.message ?? "")));
            if (!retryable) throw error;
            // A short exponential pause avoids hammering a source while still
            // keeping retries responsive in the browser.
            await new Promise((resolve) => setTimeout(resolve, 150 * (2 ** attempt)));
          }
        }

        if (!completedResponse) throw lastDownloadError ?? new Error("The audio download failed.");
        const blob = new Blob(chunks, { type: option.mimeType || "application/octet-stream" });
        saveFile(blob, filename);
        task.status = "completed";
        task.error = "";
      } catch (error) {
        if (controller.signal.aborted || error?.name === "AbortError") {
          task.status = "cancelled";
          task.error = "Download cancelled.";
        } else {
          task.status = "failed";
          task.error = error instanceof Error ? error.message : "The download failed.";
        }
      }
      return emit(task, onUpdate);
    })();

    return Object.freeze({ id, promise });
  }

  function cancel(id) {
    const task = tasks.get(id);
    if (!task || task.status !== "downloading") return false;
    task.controller.abort();
    return true;
  }

  function retry(id, hooks = {}) {
    const task = tasks.get(id);
    if (!task || !["failed", "cancelled"].includes(task.status)) {
      throw new Error("Only failed or cancelled downloads can be retried.");
    }
    return start(task.track, task.option, hooks);
  }

  function listTasks() {
    return [...tasks.values()].map(snapshot);
  }

  function dispose() {
    for (const task of tasks.values()) {
      if (task.status === "downloading") task.controller.abort();
    }
  }

  return Object.freeze({ getOptions, start, cancel, retry, listTasks, dispose });
}
