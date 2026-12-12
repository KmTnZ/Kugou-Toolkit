import test from "node:test";
import assert from "node:assert/strict";
import { APPLICATION_NAVIGATION, FEATURE_MODULES, getNavigationItem } from "../src/core/navigation.js";

test("defines the five primary application navigation sections", () => {
  assert.deepEqual(APPLICATION_NAVIGATION.map((item) => item.id), [
    "overview", "playlist-analyzer", "music-style-analysis", "library", "settings"
  ]);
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
