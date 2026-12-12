import test from "node:test";
import assert from "node:assert/strict";
import { fetchLyrics } from "../src/providers/lyrics-client.js";

test("requests lyrics only when called and returns source metadata", async () => {
  let requestedUrl = "";
  const result = await fetchLyrics({ title: "Song Name", artists: ["Artist Name"] }, {
    fetchImpl: async (url) => {
      requestedUrl = url;
      return { ok: true, status: 200, json: async () => ({ lyrics: "Line one\nLine two" }) };
    }
  });
  assert.equal(requestedUrl, "https://api.lyrics.ovh/v1/Artist%20Name/Song%20Name");
  assert.equal(result.text, "Line one\nLine two");
  assert.equal(result.source, "lyrics.ovh");
  assert.equal(result.status, "found");
});

test("returns an empty not-found result for missing lyrics", async () => {
  const result = await fetchLyrics({ title: "Unknown", artists: ["Unknown Artist"] }, {
    fetchImpl: async () => ({ ok: false, status: 404 })
  });
  assert.equal(result.status, "not-found");
  assert.equal(result.text, "");
});

test("validates track metadata before making a request", async () => {
  await assert.rejects(fetchLyrics({ title: "Song", artists: [] }), /artist name is required/);
});
