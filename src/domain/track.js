function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function requiredText(value, fieldName) {
  if (typeof value !== "string" || value.trim().length === 0) throw new TypeError(`Track "${fieldName}" must be a non-empty string.`);
  return value.trim();
}
function optionalDate(value) {
  if (value === undefined || value === null || value === "") return null;
  let date;
  if (typeof value === "number" || /^\d+(?:\.\d+)?$/.test(String(value).trim())) {
    const numeric = Number(value);
    date = new Date(numeric < 1e11 ? numeric * 1000 : numeric);
  } else {
    date = new Date(value);
  }
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function optionalText(value, fieldName) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new TypeError(`Track "${fieldName}" must be a string when provided.`);
  return value.trim() || null;
}
export function parseContributorNames(value) {
  if (value === undefined || value === null || value === "") return Object.freeze([]);
  const rawNames = Array.isArray(value) ? value : [value];
  const names = rawNames.flatMap((raw) => {
    const text = typeof raw === "string" ? raw : raw && typeof raw === "object" ? raw.name ?? raw.producer_name ?? raw.artist_name : "";
    return typeof text === "string" ? text.split(/[、,，;；/|]+/u).map((name) => name.trim()).filter(Boolean) : [];
  });
  return Object.freeze([...new Set(names)]);
}
function normalizeArtists(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  const artists = Array.isArray(value) ? value : [value];
  return Object.freeze(artists.map((artist) => {
    if (typeof artist !== "string" || !artist.trim()) throw new TypeError("Every artist must be a non-empty string.");
    return artist.trim();
  }));
}
function normalizeIdentifiers(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError('Track "identifiers" must be an array.');
  return Object.freeze(value.map((item) => {
    if (!isPlainObject(item)) throw new TypeError("Every track identifier must be an object.");
    return Object.freeze({ provider: requiredText(item.provider, "identifier.provider"), id: requiredText(item.id, "identifier.id") });
  }));
}
function normalizeGenres(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError('Track "genres" must be an array.');
  return Object.freeze([...new Set(value.map((genre) => requiredText(genre, "genre")))]);
}
function normalizeStyleEvidence(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError('Track "styleEvidence" must be an array.');
  const allowed = new Set(["supported", "inferred", "unknown"]);
  return Object.freeze(value.map((item) => {
    if (!isPlainObject(item)) throw new TypeError("Every style evidence item must be an object.");
    const classification = item.classification ?? "supported";
    if (!allowed.has(classification)) throw new TypeError("Invalid style evidence classification.");
    const confidence = item.confidence ?? null;
    if (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) throw new TypeError("Style evidence confidence must be between 0 and 1.");
    return Object.freeze({
      label: requiredText(item.label, "styleEvidence.label"),
      source: requiredText(item.source, "styleEvidence.source"),
      classification,
      confidence,
      parentGenre: optionalText(item.parentGenre, "styleEvidence.parentGenre")
    });
  }));
}
export function normalizeTrack(input) {
  if (!isPlainObject(input)) throw new TypeError("Track must be a plain object.");
  const durationMs = input.durationMs ?? null;
  if (durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0)) throw new TypeError('Track "durationMs" must be a non-negative finite number.');
  const coverUrl = optionalText(input.coverUrl ?? input.cover ?? input.albumArt, "coverUrl");
  if (coverUrl && !/^https?:\/\//i.test(coverUrl)) throw new TypeError('Track "coverUrl" must be an HTTP or HTTPS URL.');
  const normalized = {
    title: requiredText(input.title, "title"),
    artists: normalizeArtists(input.artists),
    producers: parseContributorNames(input.producers ?? input.producer),
    album: optionalText(input.album, "album"),
    durationMs,
    isrc: optionalText(input.isrc, "isrc"),
    coverUrl,
    identifiers: normalizeIdentifiers(input.identifiers),
    genres: normalizeGenres(input.genres),
    styleEvidence: normalizeStyleEvidence(input.styleEvidence)
  };
  const addedAt = optionalDate(input.addedAt);
  if (addedAt) normalized.addedAt = addedAt;
  return Object.freeze(normalized);
}
