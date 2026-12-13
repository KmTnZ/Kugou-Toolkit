import test from "node:test";
import assert from "node:assert/strict";
import { analyzePlaylists, getTrackIdentity } from "../src/analysis/playlist-analysis.js";
import { createVennCircleLayout, createVennDiagramConfig, getVennRegionInfo } from "../src/analysis/venn-layout.js";

const track = (title, artists = ["Artist"], identifiers = []) => ({
  title, artists, identifiers
});
const playlist = (name, tracks, sourceId) => ({
  name, tracks, sourceId, provider: "kugou"
});

test("uses Kugou identifiers before title and artist fallback", () => {
  const a = track("Different title", ["Artist"], [{ provider: "kugou-hash", id: "ABC123" }]);
  const b = track("Another title", ["Other"], [{ provider: "kugou-hash", id: "abc123" }]);
  assert.equal(getTrackIdentity(a), getTrackIdentity(b));
});

test("fallback identity normalizes text but preserves version distinctions", () => {
  assert.equal(getTrackIdentity(track("Song — Name", ["ARTIST"])), getTrackIdentity(track("song name", ["Artist"])));
  assert.notEqual(getTrackIdentity(track("Song", ["Artist"])), getTrackIdentity(track("Song (Live)", ["Artist"])));
  assert.notEqual(getTrackIdentity(track("Song (Remix)", ["Artist"])), getTrackIdentity(track("Song", ["Artist"])));
});

test("computes pairwise intersections, differences, Jaccard similarity and artist overlap", () => {
  const result = analyzePlaylists([
    playlist("A", [track("One", ["Alpha"]), track("Two", ["Beta"])], "a"),
    playlist("B", [track("Two", ["Beta"]), track("Three", ["Gamma"])], "b")
  ]);

  assert.equal(result.pairwise.length, 1);
  assert.equal(result.pairwise[0].sharedTrackCount, 1);
  assert.equal(result.pairwise[0].leftOnlyTrackCount, 1);
  assert.equal(result.pairwise[0].rightOnlyTrackCount, 1);
  assert.equal(result.pairwise[0].trackSimilarity, 1 / 3);
  assert.equal(result.pairwise[0].sharedArtistCount, 1);
  assert.equal(result.pairwise[0].artistSimilarity, 1 / 3);
});

test("groups tracks by exact playlist membership for Venn visualization", () => {
  const result = analyzePlaylists([
    playlist("A", [track("Shared"), track("Only A")], "a"),
    playlist("B", [track("Shared"), track("Only B")], "b"),
    playlist("C", [track("Shared"), track("Only C")], "c")
  ]);

  const shared = result.vennGroups.find((group) => group.playlistIds.length === 3);
  assert.equal(shared.trackCount, 1);
  assert.deepEqual(shared.playlistIds, ["a", "b", "c"]);
  assert.equal(result.totalUniqueTrackCount, 4);
});

test("does not match title-only tracks across playlists when artist and provider IDs are missing", () => {
  const result = analyzePlaylists([
    playlist("A", [track("Unknown recording", [])], "a"),
    playlist("B", [track("Unknown recording", [])], "b")
  ]);

  assert.equal(result.pairwise[0].sharedTrackCount, 0);
  assert.equal(result.totalUniqueTrackCount, 2);
});

test("still counts repeated title-only entries inside the same playlist", () => {
  const result = analyzePlaylists([
    playlist("A", [track("Unknown recording", []), track("Unknown recording", [])], "a"),
    playlist("B", [track("Different recording", [])], "b")
  ]);

  assert.equal(result.playlists[0].uniqueTrackCount, 1);
  assert.equal(result.playlists[0].duplicateEntryCount, 1);
  assert.equal(result.totalUniqueTrackCount, 2);
});

test("counts repeated entries without treating them as separate set members", () => {
  const result = analyzePlaylists([
    playlist("A", [track("Repeat"), track("Repeat"), track("Unique")], "a"),
    playlist("B", [track("Repeat")], "b")
  ]);

  assert.equal(result.playlists[0].uniqueTrackCount, 2);
  assert.equal(result.playlists[0].duplicateEntryCount, 1);
  assert.equal(result.duplicateEntryCount, 1);
  assert.equal(result.pairwise[0].sharedTrackCount, 1);
});

test("requires at least two playlists and rejects duplicate playlist IDs", () => {
  assert.throws(() => analyzePlaylists([playlist("Only", [], "one")]), /at least two/);
  assert.throws(() => analyzePlaylists([
    playlist("A", [], "same"), playlist("B", [], "same")
  ]), /Duplicate playlist sourceId/);
});


test("keeps every selected playlist and full membership in the Venn diagram config", () => {
  for (const count of [4, 5, 8, 12]) {
    const ids = Array.from({ length: count }, (_, index) => `playlist-${index + 1}`);
    const names = ids.map((id, index) => `Name ${index + 1}`);
    const result = {
      playlists: ids.map((id, index) => ({ id, name: names[index] })),
      vennGroups: [
        { playlistIds: [ids[0], ids[count - 1]], trackCount: 2 },
        { playlistIds: ids, trackCount: 3 }
      ]
    };

    const config = createVennDiagramConfig(result);
    assert.deepEqual(config.ids, ids);
    assert.deepEqual(config.names, names);
    assert.deepEqual(config.groups.map((group) => group.playlistIds), [
      [ids[0], ids[count - 1]],
      ids
    ]);
    assert.deepEqual(config.groups.map((group) => group.trackCount), [2, 3]);
  }
});

test("creates a visible circle for every playlist when the Venn diagram has four or more sets", () => {
  for (const count of [4, 5, 8, 12]) {
    const ids = Array.from({ length: count }, (_, index) => `playlist-${index + 1}`);
    const names = ids.map((id) => `Name ${id}`);
    const circles = createVennCircleLayout(ids, names);
    assert.equal(circles.length, count);
    assert.deepEqual(circles.map((circle) => circle.id), ids);
    assert.ok(circles.every((circle) => Number.isFinite(circle.x) && Number.isFinite(circle.y) && circle.r > 0));
    assert.ok(circles.every((circle) => circle.x - circle.r >= 0 && circle.x + circle.r <= 800));
    assert.ok(circles.every((circle) => circle.y - circle.r >= 0 && circle.y + circle.r <= 600));
  }
  assert.throws(() => createVennCircleLayout(["a", "b", "c"], ["A", "B", "C"]), /at least four/);
});


test("classifies geometric intersections with no matching tracks as empty regions", () => {
  const groups = [
    { playlistIds: ["a"], trackCount: 4 },
    { playlistIds: ["a", "b"], trackCount: 2 },
    { playlistIds: ["b", "c"], trackCount: 1 }
  ];

  assert.deepEqual(getVennRegionInfo(["a", "b"], groups), {
    isInside: true, isEmpty: false, trackCount: 2
  });
  assert.deepEqual(getVennRegionInfo(["a", "c"], groups), {
    isInside: true, isEmpty: true, trackCount: 0
  });
  assert.deepEqual(getVennRegionInfo(["a", "b", "c"], groups), {
    isInside: true, isEmpty: true, trackCount: 0
  });
  assert.deepEqual(getVennRegionInfo([], groups), {
    isInside: false, isEmpty: false, trackCount: 0
  });
});
