import { normalizePlaylist } from "../domain/playlist.js";

function normalizeText(value) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function kugouIdentity(track) {
  const identifiers = track.identifiers
    .filter((item) => /kugou/i.test(item.provider))
    .sort((a, b) => {
      const aHash = /hash/i.test(a.provider) ? 0 : 1;
      const bHash = /hash/i.test(b.provider) ? 0 : 1;
      return aHash - bHash;
    });

  return identifiers.length > 0
    ? `kugou:${identifiers[0].id.toLocaleLowerCase("en")}`
    : null;
}

/**
 * Build a stable identity for comparison. Explicit Kugou identifiers take
 * precedence. The fallback intentionally retains version words such as
 * Remix, Live, Acoustic, and Remastered to avoid false matches.
 */
export function getTrackIdentity(track, scope = "unscoped") {
  const providerIdentity = kugouIdentity(track);
  if (providerIdentity) return providerIdentity;

  const title = normalizeText(track.title);
  const artists = [...new Set(track.artists.map(normalizeText))]
    .filter(Boolean)
    .sort();

  if (!title || artists.length === 0) {
    // Without an artist or provider ID, a title alone is not enough to
    // establish that two playlists contain the same recording. Scope this
    // fallback to its source playlist to avoid false cross-playlist matches.
    return `unmatched:${scope}:${title}:${artists.join("|")}`;
  }

  return `text:${title}::${artists.join("|")}`;
}

function countArtists(playlist) {
  const artists = new Set();
  for (const track of playlist.tracks) {
    for (const artist of track.artists) {
      const normalized = normalizeText(artist);
      if (normalized) artists.add(normalized);
    }
  }
  return artists;
}

function uniqueTrackMap(playlist, scope) {
  const map = new Map();
  const duplicateCounts = new Map();

  for (const track of playlist.tracks) {
    const identity = getTrackIdentity(track, scope);
    if (map.has(identity)) {
      duplicateCounts.set(identity, (duplicateCounts.get(identity) ?? 0) + 1);
    } else {
      map.set(identity, track);
    }
  }

  return { map, duplicateCounts };
}

function ratio(intersection, union) {
  return union === 0 ? 0 : intersection / union;
}

function pairwiseMetrics(left, right) {
  const sharedTrackIds = [...left.map.keys()].filter((id) => right.map.has(id));
  const unionTrackIds = new Set([...left.map.keys(), ...right.map.keys()]);
  const sharedArtists = [...left.artists].filter((artist) => right.artists.has(artist));
  const unionArtists = new Set([...left.artists, ...right.artists]);

  return {
    sharedTrackCount: sharedTrackIds.length,
    leftOnlyTrackCount: [...left.map.keys()].filter((id) => !right.map.has(id)).length,
    rightOnlyTrackCount: [...right.map.keys()].filter((id) => !left.map.has(id)).length,
    trackSimilarity: ratio(sharedTrackIds.length, unionTrackIds.size),
    sharedArtistCount: sharedArtists.length,
    artistSimilarity: ratio(sharedArtists.length, unionArtists.size),
    sharedTrackIds,
    sharedArtists
  };
}

/**
 * Analyze two or more playlists without mutating their source records.
 * Duplicate entries are counted separately, while set comparisons use
 * unique track identities.
 */
export function analyzePlaylists(inputPlaylists) {
  if (!Array.isArray(inputPlaylists) || inputPlaylists.length < 2) {
    throw new TypeError("Playlist analysis requires at least two playlists.");
  }

  const playlists = inputPlaylists.map((item) => normalizePlaylist(item));
  const ids = new Set();
  const prepared = playlists.map((playlist, index) => {
    const id = playlist.sourceId ?? `playlist-${index + 1}`;
    if (ids.has(id)) {
      throw new TypeError(`Duplicate playlist sourceId: ${id}`);
    }
    ids.add(id);
    return {
      id,
      name: playlist.name,
      playlist,
      ...uniqueTrackMap(playlist, id),
      artists: countArtists(playlist)
    };
  });

  const pairwise = [];
  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const metrics = pairwiseMetrics(prepared[i], prepared[j]);
      pairwise.push({
        leftPlaylistId: prepared[i].id,
        rightPlaylistId: prepared[j].id,
        ...metrics
      });
    }
  }

  const membership = new Map();
  for (const item of prepared) {
    for (const [identity, track] of item.map) {
      if (!membership.has(identity)) {
        membership.set(identity, { identity, track, playlistIds: [] });
      }
      membership.get(identity).playlistIds.push(item.id);
    }
  }

  const vennGroups = new Map();
  for (const entry of membership.values()) {
    const key = [...entry.playlistIds].sort().join("|");
    if (!vennGroups.has(key)) {
      vennGroups.set(key, {
        playlistIds: [...entry.playlistIds].sort(),
        trackCount: 0,
        tracks: []
      });
    }
    const group = vennGroups.get(key);
    group.trackCount += 1;
    group.tracks.push(entry.track);
  }

  const duplicateEntries = prepared.flatMap((item) =>
    [...item.duplicateCounts.entries()].map(([identity, extraCount]) => ({
      playlistId: item.id,
      identity,
      extraCount,
      track: item.map.get(identity)
    }))
  );

  return Object.freeze({
    playlistCount: prepared.length,
    playlists: prepared.map((item) => ({
      id: item.id,
      name: item.name,
      trackCount: item.playlist.trackCount,
      uniqueTrackCount: item.map.size,
      duplicateEntryCount: [...item.duplicateCounts.values()].reduce((sum, count) => sum + count, 0),
      artistCount: item.artists.size
    })),
    totalUniqueTrackCount: membership.size,
    duplicateEntryCount: duplicateEntries.reduce((sum, item) => sum + item.extraCount, 0),
    duplicateEntries,
    pairwise,
    vennGroups: [...vennGroups.values()],
    trackMembership: [...membership.values()]
  });
}
