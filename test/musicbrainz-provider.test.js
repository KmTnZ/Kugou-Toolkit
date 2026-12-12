import test from "node:test";
import assert from "node:assert/strict";
import { fetchMusicBrainzTags } from "../src/providers/musicbrainz-client.js";

test("searches for the selected recording and retrieves its tags on demand", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes("/recording/?")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          recordings: [{
            id: "recording-id",
            title: "Track Name",
            "artist-credit": [{ name: "Artist Name" }]
          }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ tags: [{ name: "Dubstep", count: 12 }, { name: "Electronic", count: 4 }] })
    };
  };

  const tags = await fetchMusicBrainzTags(
    { title: "Track Name", artists: ["Artist Name"] },
    { apiRoot: "https://metadata.example/ws/2", fetchImpl }
  );

  assert.equal(calls.length, 2);
  assert.match(calls[0], /recording/);
  assert.match(calls[1], /recording-id/);
  assert.deepEqual(tags.map((tag) => tag.label), ["Dubstep", "Electronic"]);
  assert.equal(tags[0].source, "MusicBrainz");
});

test("returns an empty list when no recording matches", async () => {
  let calls = 0;
  const tags = await fetchMusicBrainzTags({ title: "Unknown", artists: ["Nobody"] }, {
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, status: 200, json: async () => ({ recordings: [] }) };
    }
  });
  assert.deepEqual(tags, []);
  assert.equal(calls, 1);
});

test("requires a title and artist", async () => {
  await assert.rejects(fetchMusicBrainzTags({ title: "Song", artists: [] }), /title and artist/);
});
