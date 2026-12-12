import test from "node:test";
import assert from "node:assert/strict";
import { fetchKugouPlaylist } from "../src/providers/kugou-playlist-client.js";

test("imports tracks from a Kugou playlist link and normalizes track metadata", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = new URL(url);
    return {
      ok: true,
      json: async () => ({
        data: {
          name: "Electronic Set",
          info: [{
            songname: "Signal",
            singername: "Artist",
            duration: 215,
            hash: "A1B2C3",
            imgUrl: "https://example.com/cover.jpg"
          }]
        }
      })
    };
  };

  try {
    const playlist = await fetchKugouPlaylist("https://www.kugou.com/songlist/gcid_3_123456_4_0/");
    assert.equal(requestedUrl.hostname, "mobilecdn.kugou.com");
    assert.equal(requestedUrl.searchParams.get("specialid"), "123456");
    assert.equal(playlist.name, "Electronic Set");
    assert.equal(playlist.trackCount, 1);
    assert.equal(playlist.tracks[0].title, "Signal");
    assert.deepEqual(playlist.tracks[0].artists, ["Artist"]);
    assert.equal(playlist.tracks[0].durationMs, 215000);
    assert.equal(playlist.tracks[0].identifiers[0].id, "A1B2C3");
    assert.equal(playlist.tracks[0].coverUrl, "https://example.com/cover.jpg");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
