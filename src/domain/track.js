/**
 * Normalize provider-specific track data into a small shared domain model.
 * Provider adapters are responsible for mapping their raw fields into this shape.
 */

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requiredText(value, fieldName) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`Track "${fieldName}" must be a non-empty string.`);
  }

  return value.trim();
}

function optionalText(value, fieldName) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new TypeError(`Track "${fieldName}" must be a string when provided.`);
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function normalizeArtists(value) {
  if (value === undefined || value === null) {
    return Object.freeze([]);
  }

  const artists = Array.isArray(value) ? value : [value];

  const normalized = artists.map((artist) => {
    if (typeof artist !== "string" || artist.trim().length === 0) {
      throw new TypeError("Every artist must be a non-empty string.");
    }

    return artist.trim();
  });

  return Object.freeze(normalized);
}

function normalizeIdentifiers(value) {
  if (value === undefined || value === null) {
    return Object.freeze([]);
  }

  if (!Array.isArray(value)) {
    throw new TypeError('Track "identifiers" must be an array.');
  }

  const normalized = value.map((identifier) => {
    if (!isPlainObject(identifier)) {
      throw new TypeError("Every track identifier must be an object.");
    }

    return Object.freeze({
      provider: requiredText(identifier.provider, "identifier.provider"),
      id: requiredText(identifier.id, "identifier.id")
    });
  });

  return Object.freeze(normalized);
}

/**
 * @param {object} input Provider-neutral track fields.
 * @returns {Readonly<object>} A normalized, immutable track record.
 */
export function normalizeTrack(input) {
  if (!isPlainObject(input)) {
    throw new TypeError("Track must be a plain object.");
  }

  const durationMs = input.durationMs ?? null;

  if (
    durationMs !== null &&
    (!Number.isFinite(durationMs) || durationMs < 0)
  ) {
    throw new TypeError('Track "durationMs" must be a non-negative finite number.');
  }

  return Object.freeze({
    title: requiredText(input.title, "title"),
    artists: normalizeArtists(input.artists),
    album: optionalText(input.album, "album"),
    durationMs,
    isrc: optionalText(input.isrc, "isrc"),
    identifiers: normalizeIdentifiers(input.identifiers)
  });
}
