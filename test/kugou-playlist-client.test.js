import test from "node:test";
import assert from "node:assert/strict";
import { fetchKugouPlaylist, fetchKugouTrackDetails } from "../src/providers/kugou-playlist-client.js";

const resolvedPlaylist = {
  id: "playlist-123",
  name: "Electronic Set",
  trackCount: 80,
  sourceUrl: "https://www.kugou.com/songlist/gcid_3_example/",
  description: "",
  tracks: [{
    title: "Signal",
    artist: "Artist",
    album: "Night Drive",
    id: "A1B2C3D4E5F60718293A4B5C6D7E8F90",
    durationMs: 215000,
    coverUrl: "https://example.com/cover.jpg"
  }]
};

test("uses the vendored Kugou parser before contacting the resolver", async () => {
  let resolverCalled = false;
  const playlist = await fetchKugouPlaylist("https://www.kugou.com/songlist/gcid_3_example/", {
    provider: { parse: async () => resolvedPlaylist },
    fetch: async () => { resolverCalled = true; throw new Error("Resolver should not be called"); }
  });

  assert.equal(resolverCalled, false);
  assert.equal(playlist.name, "Electronic Set");
  assert.equal(playlist.trackCount, 1);
  assert.equal(playlist.reportedTrackCount, 80);
  assert.equal(playlist.sourceId, "kugou-playlist-123");
  assert.equal(playlist.tracks[0].title, "Signal");
  assert.deepEqual(playlist.tracks[0].artists, ["Artist"]);
  assert.equal(playlist.tracks[0].durationMs, 215000);
  assert.equal(playlist.tracks[0].identifiers[0].id, "A1B2C3D4E5F60718293A4B5C6D7E8F90");
  assert.equal(playlist.tracks[0].coverUrl, "https://example.com/cover.jpg");
});

test("uses the public resolver only as a transport fallback", async () => {
  let requestedUrl;
  const playlist = await fetchKugouPlaylist("https://www.kugou.com/songlist/gcid_3_example/", {
    provider: {
      parse: async () => {
        const error = new Error("Browser transport blocked the direct Kugou request.");
        error.code = "UPSTREAM_ERROR";
        throw error;
      }
    },
    fetch: async (url, options) => {
      requestedUrl = new URL(url);
      assert.equal(options.headers.Accept, "application/json");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            kind: "playlist",
            platform: "kugou",
            result: {
              id: "playlist-123",
              name: "Electronic Set",
              trackCount: 80,
              tracks: [{
                title: "Signal",
                artist: "Artist",
                album: "Night Drive",
                id: "A1B2C3D4E5F60718293A4B5C6D7E8F90",
                durationMs: 215000,
                coverUrl: "https://example.com/cover.jpg"
              }]
            }
          }
        })
      };
    }
  });

  assert.equal(requestedUrl.origin, "https://playlistout-api.lengxiqwq.com");
  assert.equal(requestedUrl.pathname, "/api/v1/resolve");
  assert.equal(requestedUrl.searchParams.get("type"), "playlist");
  assert.equal(requestedUrl.searchParams.get("platform"), "kugou");
  assert.match(requestedUrl.searchParams.get("q"), /gcid_3_example/);
  assert.equal(playlist.name, "Electronic Set");
  assert.equal(playlist.trackCount, 1);
  assert.match(playlist.description, /1 of 80 tracks/);
});

test("reports resolver errors when the local transport is unavailable", async () => {
  await assert.rejects(
    fetchKugouPlaylist("https://www.kugou.com/songlist/404", {
      provider: { parse: async () => { const error = new Error("Network blocked"); error.code = "UPSTREAM_ERROR"; throw error; } },
      fetch: async () => ({
        ok: false,
        status: 404,
        json: async () => ({ success: false, error: { code: "PLAYLIST_NOT_FOUND" } })
      })
    }),
    /could not be found/
  );
});

test("rejects empty input before making a network request", async () => {
  await assert.rejects(fetchKugouPlaylist("  "), /Paste a Kugou playlist link/);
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
