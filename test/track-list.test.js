import test from "node:test";
import assert from "node:assert/strict";
import { filterAndSortTracks } from "../src/ui/track-list.js";

const tracks = [
  { title: "Zebra", artists: ["Alpha"] },
  { title: "A Song", artists: ["Beta"] },
  { title: "Middle", artists: ["Gamma"] },
  { title: "Another A Song", artists: ["Alpha"] }
];

test("keeps the original playlist order by default", () => {
  assert.deepEqual(filterAndSortTracks(tracks).map((entry) => entry.index), [0, 1, 2, 3]);
});

test("filters by title and artist keywords without changing original indices", () => {
  assert.deepEqual(filterAndSortTracks(tracks, "alpha").map((entry) => entry.index), [0, 3]);
  assert.deepEqual(filterAndSortTracks(tracks, "another a").map((entry) => entry.index), [3]);
});

test("sorts by title alphabetically and preserves stable order for equal titles", () => {
  const sorted = filterAndSortTracks(tracks, "", "title");
  assert.deepEqual(sorted.map((entry) => entry.track.title), [
    "A Song", "Another A Song", "Middle", "Zebra"
  ]);
});

test("combines keyword filtering with title sorting", () => {
  const sorted = filterAndSortTracks(tracks, "a", "title");
  assert.deepEqual(sorted.map((entry) => entry.track.title), [
    "A Song", "Another A Song", "Zebra"
  ]);
});
