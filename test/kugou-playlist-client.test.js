import test from "node:test";
import assert from "node:assert/strict";
import { fetchKugouPlaylist, fetchKugouTrackDetails } from "../src/providers/kugou-playlist-client.js";

const resolverPayload = {
  success: true,
  data: {
    kind: "playlist",
    platform: "kugou",
    result: {
      id: "playlist-123",
      name: "Electronic Set",
      trackCount: 80,
      description: "A test playlist",
      tracks: [{
        title: "Signal",
        artist: "Artist",
        album: "Night Drive",
        hash: "A1B2C3D4E5F60718293A4B5C6D7E8F90",
        durationMs: 215000,
        coverUrl: "https://example.com/cover.jpg"
      }]
    }
  }
};

test("resolves Kugou short links directly through the existing Playlist Out API", async () => {
  const inputs = [
    "https://t1.kugou.com/2Zypp8aG8V2",
    "https://t1.kugou.com/2ZywZ77G8V2"
  ];

  for (const input of inputs) {
    let requestedUrl;
    const playlist = await fetchKugouPlaylist(input, {
      fetch: async (url) => {
        requestedUrl = new URL(url);
        return { ok: true, json: async () => structuredClone(resolverPayload) };
      }
    });

    assert.equal(requestedUrl.origin, "https://playlistout-api.lengxiqwq.com");
    assert.equal(requestedUrl.pathname, "/api/v1/resolve");
    assert.equal(requestedUrl.searchParams.get("q"), input);
    assert.equal(requestedUrl.searchParams.get("type"), "playlist");
    assert.equal(requestedUrl.searchParams.get("platform"), "kugou");
    assert.equal(playlist.name, "Electronic Set");
    assert.equal(playlist.trackCount, 1);
    assert.equal(playlist.reportedTrackCount, 80);
    assert.equal(playlist.sourceId, "kugou-playlist-123");
    assert.equal(playlist.tracks[0].title, "Signal");
    assert.deepEqual(playlist.tracks[0].artists, ["Artist"]);
    assert.equal(playlist.tracks[0].durationMs, 215000);
    assert.equal(playlist.tracks[0].identifiers[0].id, "A1B2C3D4E5F60718293A4B5C6D7E8F90");
    assert.equal(playlist.tracks[0].coverUrl, "https://example.com/cover.jpg");
  }
});

test("rejects empty input before making a network request", async () => {
  let fetchCalled = false;
  await assert.rejects(
    fetchKugouPlaylist("  ", { fetch: async () => { fetchCalled = true; } }),
    /Paste a Kugou playlist link/
  );
  assert.equal(fetchCalled, false);
});

test("reports resolver rate limits with a useful message", async () => {
  await assert.rejects(
    fetchKugouPlaylist("https://t1.kugou.com/example", {
      fetch: async () => ({
        ok: false,
        status: 429,
        json: async () => ({ success: false, error: { code: "RATE_LIMITED" } })
      })
    }),
    /resolver is busy/
  );
});

test("times out when the resolver does not return a response body", async () => {
  await assert.rejects(
    fetchKugouPlaylist("https://t1.kugou.com/example", {
      timeoutMs: 5,
      fetch: async (_url, options) => new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          reject(new DOMException("The request was aborted", "AbortError"));
        }, { once: true });
      })
    }),
    /timed out/
  );
});

test("loads Kugou song metadata using the track hash ID", async () => {
  let requestedUrl;
  const details = await fetchKugouTrackDetails({
    identifiers: [{ provider: "kugou-hash", id: "CB7EE97F4CC11C4EA7A1FA4B516A5D97" }]
  }, {
    fetch: async (url) => {
      requestedUrl = new URL(url);
      return {
        ok: true,
        text: async () => JSON.stringify({
          errcode: 0,
          hash: "CB7EE97F4CC11C4EA7A1FA4B516A5D97",
          songName: "Signal",
          singerName: "Artist",
          albumName: "Night Drive",
          timeLength: 200,
          imgUrl: "https://example.com/cover.jpg",
          bitRate: 320
        })
      };
    }
  });

  assert.equal(requestedUrl.hostname, "m.kugou.com");
  assert.equal(requestedUrl.pathname, "/app/i/getSongInfo.php");
  assert.equal(requestedUrl.searchParams.get("cmd"), "playInfo");
  assert.equal(requestedUrl.searchParams.get("hash"), "CB7EE97F4CC11C4EA7A1FA4B516A5D97");
  assert.equal(details.title, "Signal");
  assert.equal(details.artists, "Artist");
  assert.equal(details.album, "Night Drive");
  assert.equal(details.durationMs, 200000);
  assert.equal(details.bitRate, 320);
});

test("requires a Kugou hash before requesting song details", async () => {
  await assert.rejects(
    fetchKugouTrackDetails({ identifiers: [{ provider: "kugou-song-id", id: "12345" }] }),
    /32-character Kugou hash ID/
  );
});
