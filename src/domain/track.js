function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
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
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new TypeError(`Track "${fieldName}" must be a string when provided.`);
  }
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function normalizeArtists(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  const artists = Array.isArray(value) ? value : [value];
  return Object.freeze(artists.map((artist) => {
    if (typeof artist !== "string" || artist.trim().length === 0) {
      throw new TypeError("Every artist must be a non-empty string.");
    }
    return artist.trim();
  }));
}

function normalizeIdentifiers(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError('Track "identifiers" must be an array.');
  return Object.freeze(value.map((identifier) => {
    if (!isPlainObject(identifier)) throw new TypeError("Every track identifier must be an object.");
    return Object.freeze({
      provider: requiredText(identifier.provider, "identifier.provider"),
      id: requiredText(identifier.id, "identifier.id")
    });
  }));
}

function normalizeGenres(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError('Track "genres" must be an array.');
  const genres = [...new Set(value.map((genre) => requiredText(genre, "genre")))];
  return Object.freeze(genres);
}

function normalizeStyleEvidence(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError('Track "styleEvidence" must be an array.');
  const allowed = new Set(["supported", "inferred", "unknown"]);
  return Object.freeze(value.map((item) => {
    if (!isPlainObject(item)) throw new TypeError("Every style evidence item must be an object.");
    const classification = item.classification ?? "supported";
    if (!allowed.has(classification)) {
      throw new TypeError('Style evidence classification must be "supported", "inferred", or "unknown".');
    }
    const confidence = item.confidence ?? null;
    if (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) {
      throw new TypeError("Style evidence confidence must be between 0 and 1.");
    }
    return Object.freeze({
      label: requiredText(item.label, "styleEvidence.label"),
      source: requiredText(item.source, "styleEvidence.source"),
      classification,
      confidence,
      parentGenre: optionalText(item.parentGenre, "styleEvidence.parentGenre")
    });
  }));
}

/**
 * Normalize provider-specific metadata into a shared immutable track record.
 */
export function normalizeTrack(input) {
  if (!isPlainObject(input)) throw new TypeError("Track must be a plain object.");
  const durationMs = input.durationMs ?? null;
  if (durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0)) {
    throw new TypeError('Track "durationMs" must be a non-negative finite number.');
  }

  return Object.freeze({
    title: requiredText(input.title, "title"),
    artists: normalizeArtists(input.artists),
    album: optionalText(input.album, "album"),
    durationMs,
    isrc: optionalText(input.isrc, "isrc"),
    identifiers: normalizeIdentifiers(input.identifiers),
    genres: normalizeGenres(input.genres),
    styleEvidence: normalizeStyleEvidence(input.styleEvidence)
  });
}
