import test from "node:test";
import assert from "node:assert/strict";

import { createModuleRegistry } from "../src/core/module-registry.js";

test("registers a module and applies safe defaults", () => {
  const registry = createModuleRegistry();

  const entry = registry.register({
    id: "playlist-tools",
    name: "Playlist Tools"
  });

  assert.equal(entry.id, "playlist-tools");
  assert.equal(entry.name, "Playlist Tools");
  assert.equal(entry.version, "0.1.0");
  assert.equal(entry.category, "general");
  assert.deepEqual(entry.capabilities, []);
  assert.equal(registry.size, 1);
});

test("trims text and removes duplicate capabilities", () => {
  const registry = createModuleRegistry();

  const entry = registry.register({
    id: "metadata-tools",
    name: " Metadata Tools ",
    description: "  Read and normalize metadata. ",
    category: " metadata ",
    capabilities: ["read-tags", "read-tags", " normalize-tags "]
  });

  assert.equal(entry.name, "Metadata Tools");
  assert.equal(entry.description, "Read and normalize metadata.");
  assert.equal(entry.category, "metadata");
  assert.deepEqual(entry.capabilities, ["read-tags", "normalize-tags"]);
  assert.ok(Object.isFrozen(entry));
  assert.ok(Object.isFrozen(entry.capabilities));
});

test("rejects invalid definitions and identifiers", () => {
  const registry = createModuleRegistry();

  assert.throws(() => registry.register(null), /plain object/);
  assert.throws(
    () => registry.register({ id: "Bad_ID", name: "Invalid" }),
    /lowercase letters/
  );
  assert.throws(
    () => registry.register({ id: "valid-id", name: "   " }),
    /non-empty string/
  );
  assert.throws(
    () => registry.register({
      id: "bad-capabilities",
      name: "Bad capabilities",
      capabilities: "read"
    }),
    /array of strings/
  );
});

test("rejects duplicate module identifiers", () => {
  const registry = createModuleRegistry();

  registry.register({ id: "playlist-tools", name: "Playlist Tools" });

  assert.throws(
    () => registry.register({ id: "playlist-tools", name: "Another module" }),
    /already registered/
  );
});

test("gets, filters, and unregisters modules", () => {
  const registry = createModuleRegistry();

  registry.register({
    id: "playlist-tools",
    name: "Playlist Tools",
    category: "playlist"
  });
  registry.register({
    id: "tag-tools",
    name: "Tag Tools",
    category: "metadata"
  });

  assert.equal(registry.has("playlist-tools"), true);
  assert.equal(registry.get("missing"), null);
  assert.equal(registry.list().length, 2);
  assert.deepEqual(
    registry.list({ category: "playlist" }).map((item) => item.id),
    ["playlist-tools"]
  );

  assert.equal(registry.unregister("playlist-tools"), true);
  assert.equal(registry.unregister("playlist-tools"), false);
  assert.equal(registry.size, 1);
});

test("returns a new list so callers cannot mutate registry storage", () => {
  const registry = createModuleRegistry();
  registry.register({ id: "playlist-tools", name: "Playlist Tools" });

  const firstList = registry.list();
  firstList.length = 0;

  assert.equal(registry.size, 1);
  assert.equal(registry.list().length, 1);
});
