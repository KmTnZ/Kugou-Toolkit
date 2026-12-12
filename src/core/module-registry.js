/**
 * A small, dependency-free registry for independent toolkit modules.
 *
 * The registry deliberately does not know about Kugou APIs, file formats,
 * network access, or UI rendering. Those belong to feature modules and
 * adapters built on top of this core.
 */

const MODULE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requireText(value, fieldName) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`Module "${fieldName}" must be a non-empty string.`);
  }

  return value.trim();
}

function normalizeCapabilities(value) {
  if (value === undefined) {
    return Object.freeze([]);
  }

  if (!Array.isArray(value)) {
    throw new TypeError('Module "capabilities" must be an array of strings.');
  }

  const normalized = [];
  const seen = new Set();

  for (const capability of value) {
    if (typeof capability !== "string" || capability.trim().length === 0) {
      throw new TypeError(
        'Every module capability must be a non-empty string.'
      );
    }

    const item = capability.trim();

    if (!seen.has(item)) {
      seen.add(item);
      normalized.push(item);
    }
  }

  return Object.freeze(normalized);
}

/**
 * Create an isolated module registry.
 *
 * A module definition has this shape:
 * {
 *   id: "playlist-tools",
 *   name: "Playlist Tools",
 *   description: "Tools for working with playlists.",
 *   version: "0.1.0",
 *   category: "playlist",
 *   capabilities: ["read-playlist"]
 * }
 */
export function createModuleRegistry() {
  const modules = new Map();

  function register(definition) {
    if (!isPlainObject(definition)) {
      throw new TypeError("Module definition must be a plain object.");
    }

    const id = requireText(definition.id, "id");

    if (!MODULE_ID_PATTERN.test(id)) {
      throw new TypeError(
        'Module "id" may contain lowercase letters, numbers, and single hyphens.'
      );
    }

    if (modules.has(id)) {
      throw new Error(`A module with id "${id}" is already registered.`);
    }

    const name = requireText(definition.name, "name");
    const version = requireText(definition.version ?? "0.1.0", "version");
    const description =
      typeof definition.description === "string"
        ? definition.description.trim()
        : "";

    const category =
      definition.category === undefined
        ? "general"
        : requireText(definition.category, "category");

    const moduleRecord = Object.freeze({
      id,
      name,
      description,
      version,
      category,
      capabilities: normalizeCapabilities(definition.capabilities)
    });

    modules.set(id, moduleRecord);
    return moduleRecord;
  }

  function get(id) {
    return modules.get(id) ?? null;
  }

  function list(options = {}) {
    if (!isPlainObject(options)) {
      throw new TypeError("List options must be a plain object.");
    }

    const category =
      options.category === undefined
        ? undefined
        : requireText(options.category, "category");

    const records = [...modules.values()];

    return category === undefined
      ? records
      : records.filter((item) => item.category === category);
  }

  function unregister(id) {
    return modules.delete(id);
  }

  return Object.freeze({
    register,
    get,
    list,
    has: (id) => modules.has(id),
    unregister,
    get size() {
      return modules.size;
    }
  });
}
