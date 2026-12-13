import test from "node:test";
import assert from "node:assert/strict";
import { APPLICATION_NAVIGATION, FEATURE_MODULES, getNavigationItem } from "../src/core/navigation.js";

test("defines the six primary application navigation sections", () => {
  assert.deepEqual(APPLICATION_NAVIGATION.map((item) => item.id), [
    "overview", "playlist-analyzer", "analysis", "search", "library", "settings"
  ]);
});

test("labels import and analysis destinations clearly", () => {
  assert.equal(getNavigationItem("playlist-analyzer").label, "Music Import");
  assert.equal(getNavigationItem("analysis").label, "Analysis");
  assert.equal(getNavigationItem("search").label, "Search");
});

test("does not expose a standalone Lyrics editor", () => {
  assert.equal(FEATURE_MODULES.some((item) => item.id === "lyrics"), false);
  assert.equal(APPLICATION_NAVIGATION.some((item) => item.id === "lyrics"), false);
});

test("looks up navigation items by stable identifier", () => {
  assert.equal(getNavigationItem("library").label, "Library");
  assert.equal(getNavigationItem("settings").label, "Settings");
  assert.equal(getNavigationItem("missing"), null);
});
