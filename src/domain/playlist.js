/**
 * Normalize playlist data while preserving track order and duplicates.
 * Raw provider responses should be converted by adapters before this layer.
 */

import { normalizeTrack } from "./track.js";

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requiredText(value, fieldName) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`Playlist "${fieldName}" must be a non-empty string.`);
  }

  return value.trim();
}

function optionalText(value, fieldName) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new TypeError(`Playlist "${fieldName}" must be a string when provided.`);
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * @param {object} input Provider-neutral playlist fields.
 * @returns {Readonly<object>} A normalized, immutable playlist record.
 */
export function normalizePlaylist(input) {
  if (!isPlainObject(input)) {
    throw new TypeError("Playlist must be a plain object.");
  }

  if (!Array.isArray(input.tracks)) {
    throw new TypeError('Playlist "tracks" must be an array.');
  }

  const tracks = input.tracks.map((track) => normalizeTrack(track));

  const coverUrl = optionalText(input.coverUrl, "coverUrl");
  if (coverUrl && !/^https?:\\/\\//i.test(coverUrl)) {
    throw new TypeError('Playlist "coverUrl" must be an HTTP or HTTPS URL.');
  }
  const tagsInput = input.tags ?? [];
  if (!Array.isArray(tagsInput)) throw new TypeError('Playlist "tags" must be an array.');
  const tags = Object.freeze([...new Set(tagsInput.map((tag) => requiredText(tag, "tag")))]);
  const retrievalInput = input.retrieval ?? null;
  let retrieval = null;
  if (retrievalInput !== null) {
    if (!isPlainObject(retrievalInput)) throw new TypeError('Playlist "retrieval" must be an object.');
    const mode = retrievalInput.mode ?? "full";
    if (!["full", "partial", "preview"].includes(mode)) throw new TypeError('Playlist "retrieval.mode" is invalid.');
    const count = (key) => {
      const value = retrievalInput[key];
      if (value === undefined || value === null) return null;
      const numeric = Number(value);
      if (!Number.isFinite(numeric) || numeric < 0) throw new TypeError('Playlist "retrieval.' + key + '" must be a non-negative number.');
      return numeric;
    };
    retrieval = Object.freeze({
      mode,
      reason: optionalText(retrievalInput.reason, "retrieval.reason"),
      message: optionalText(retrievalInput.message, "retrieval.message"),
      expectedCount: count("expectedCount"),
      retrievedCount: count("retrievedCount"),
      skippedCount: count("skippedCount")
    });
  }
  const optionalCount = (value, fieldName) => {
    if (value === undefined || value === null || value === "") return null;
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) throw new TypeError('Playlist "' + fieldName + '" must be a non-negative number.');
    return numeric;
  };
  return Object.freeze({
    name: requiredText(input.name, "name"),
    description: optionalText(input.description, "description"),
    provider: optionalText(input.provider, "provider"),
    sourceId: optionalText(input.sourceId, "sourceId"),
    creator: optionalText(input.creator, "creator"),
    coverUrl,
    sourceUrl: optionalText(input.sourceUrl, "sourceUrl"),
    createTime: optionalCount(input.createTime, "createTime"),
    playCount: optionalCount(input.playCount, "playCount"),
    reportedTrackCount: optionalCount(input.reportedTrackCount, "reportedTrackCount"),
    tags,
    retrieval,
    tracks: Object.freeze(tracks),
    trackCount: tracks.length
  });
}
