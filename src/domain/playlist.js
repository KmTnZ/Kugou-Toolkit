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
  const reportedTrackCount = Number.isInteger(input.reportedTrackCount) &&
    input.reportedTrackCount >= tracks.length
    ? input.reportedTrackCount
    : null;

  return Object.freeze({
    name: requiredText(input.name, "name"),
    description: optionalText(input.description, "description"),
    provider: optionalText(input.provider, "provider"),
    sourceId: optionalText(input.sourceId, "sourceId"),
    tracks: Object.freeze(tracks),
    trackCount: tracks.length,
    ...(reportedTrackCount !== null ? { reportedTrackCount } : {})
  });
}
