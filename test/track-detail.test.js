import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTrack, parseContributorNames } from "../src/domain/track.js";

test("splits producer credits on Chinese and Western separators", () => {
  assert.deepEqual(parseContributorNames("A、B, C，D; E；F / G | H"), ["A", "B", "C", "D", "E", "F", "G", "H"]);
  assert.deepEqual(parseContributorNames([{ name: "Producer A" }, { producer_name: "Producer B、Producer C" }]), ["Producer A", "Producer B", "Producer C"]);
});

test("normalizes track cover and producer metadata", () => {
  const track = normalizeTrack({ title: "Track", artists: ["Artist"], producer: "Producer A、Producer B", cover: "https://example.com/cover.jpg" });
  assert.deepEqual(track.producers, ["Producer A", "Producer B"]);
  assert.equal(track.coverUrl, "https://example.com/cover.jpg");
});

test("rejects non-http cover URLs", () => {
  assert.throws(() => normalizeTrack({ title: "Track", coverUrl: "javascript:alert(1)" }), /HTTP or HTTPS/);
});
