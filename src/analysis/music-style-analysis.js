import { normalizePlaylist } from "../domain/playlist.js";

function keyOf(value) {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en").replace(/\s+/g, " ");
}

function trackIdentity(track) {
  const kugou = track.identifiers.find((id) => /kugou/i.test(id.provider));
  return kugou ? "k:" + kugou.id.toLowerCase() :
    "t:" + keyOf(track.title) + "::" + track.artists.map(keyOf).sort().join("|");
}

function addEvidence(map, label, evidence, track, playlistId) {
  const key = keyOf(label);
  if (!key) return;
  if (!map.has(key)) {
    map.set(key, {
      label: label.trim(), trackIds: new Set(), artists: new Set(),
      playlistIds: new Set(), sources: new Set(), classifications: new Set(),
      confidences: []
    });
  }
  const item = map.get(key);
  item.trackIds.add(trackIdentity(track));
  track.artists.forEach((artist) => item.artists.add(artist));
  item.playlistIds.add(playlistId);
  item.sources.add(evidence.source);
  item.classifications.add(evidence.classification);
  if (evidence.confidence !== null) item.confidences.push(evidence.confidence);
}

function serializeGenre(item, totalTracks) {
  const confidence = item.confidences.length
    ? item.confidences.reduce((sum, value) => sum + value, 0) / item.confidences.length
    : null;
  const classifications = [...item.classifications];
  const classification = classifications.includes("supported")
    ? "supported"
    : classifications.includes("inferred") ? "inferred" : "unknown";

  return {
    label: item.label,
    trackCount: item.trackIds.size,
    share: totalTracks === 0 ? 0 : item.trackIds.size / totalTracks,
    artistCount: item.artists.size,
    playlistCount: item.playlistIds.size,
    sources: [...item.sources].sort(),
    classification,
    confidence
  };
}

export function analyzeMusicStyles(inputPlaylists, options = {}) {
  if (!Array.isArray(inputPlaylists) || inputPlaylists.length === 0) {
    throw new TypeError("Music style analysis requires at least one playlist.");
  }

  const playlists = inputPlaylists.map((item) => normalizePlaylist(item));
  const genreMap = new Map();
  const artistMap = new Map();
  let totalTracks = 0;
  const classifiedTrackKeys = new Set();
  const unknownTrackKeys = new Set();

  playlists.forEach((playlist, index) => {
    const playlistId = playlist.sourceId ?? "playlist-" + (index + 1);
    playlist.tracks.forEach((track) => {
      totalTracks += 1;
      const trackKey = trackIdentity(track);
      const evidenceItems = [
        ...track.genres.map((label) => ({
          label, source: playlist.provider ?? "imported-metadata",
          classification: "supported", confidence: null, parentGenre: null
        })),
        ...track.styleEvidence
      ];

      if (evidenceItems.length === 0) unknownTrackKeys.add(trackKey);
      else classifiedTrackKeys.add(trackKey);

      for (const evidence of evidenceItems) {
        addEvidence(genreMap, evidence.label, evidence, track, playlistId);
      }

      for (const artist of track.artists) {
        const artistKey = keyOf(artist);
        if (!artistMap.has(artistKey)) {
          artistMap.set(artistKey, { name: artist, trackKeys: new Set(), genres: new Set(), sources: new Set() });
        }
        const item = artistMap.get(artistKey);
        item.trackKeys.add(trackKey);
        evidenceItems.forEach((evidence) => {
          item.genres.add(evidence.label);
          item.sources.add(evidence.source);
        });
      }
    });
  });

  for (const trackKey of classifiedTrackKeys) unknownTrackKeys.delete(trackKey);

  const genres = [...genreMap.values()]
    .map((item) => serializeGenre(item, classifiedTrackKeys.size))
    .sort((a, b) => b.trackCount - a.trackCount || a.label.localeCompare(b.label));

  const taxonomy = options.taxonomy ?? {};
  const hierarchyMap = new Map();
  for (const genre of genres) {
    const parent = taxonomy[genre.label] ?? "Uncategorized";
    if (!hierarchyMap.has(parent)) hierarchyMap.set(parent, []);
    hierarchyMap.get(parent).push(genre.label);
  }

  const artistAnalysis = [...artistMap.values()]
    .map((artist) => ({
      artist: artist.name,
      trackCount: artist.trackKeys.size,
      genres: [...artist.genres].sort(),
      sources: [...artist.sources].sort()
    }))
    .sort((a, b) => b.trackCount - a.trackCount || a.artist.localeCompare(b.artist));

  const playlistGenreSets = playlists.map((playlist, index) => {
    const set = new Set();
    playlist.tracks.forEach((track) => {
      [...track.genres, ...track.styleEvidence.map((item) => item.label)].forEach((label) => set.add(keyOf(label)));
    });
    return { id: playlist.sourceId ?? "playlist-" + (index + 1), name: playlist.name, genres: set };
  });

  const genreOverlap = [];
  for (let i = 0; i < playlistGenreSets.length; i += 1) {
    for (let j = i + 1; j < playlistGenreSets.length; j += 1) {
      const left = playlistGenreSets[i];
      const right = playlistGenreSets[j];
      const shared = [...left.genres].filter((genre) => right.genres.has(genre));
      const union = new Set([...left.genres, ...right.genres]);
      genreOverlap.push({
        leftPlaylistId: left.id, rightPlaylistId: right.id,
        sharedGenreCount: shared.length,
        similarity: union.size === 0 ? 0 : shared.length / union.size,
        sharedGenres: shared
      });
    }
  }

  return Object.freeze({
    playlistCount: playlists.length,
    totalTracks,
    classifiedTrackCount: classifiedTrackKeys.size,
    unknownTrackCount: unknownTrackKeys.size,
    genreDistribution: genres,
    genreHierarchy: [...hierarchyMap.entries()].map(([parent, children]) => ({ parent, children })),
    artistAnalysis,
    genreOverlap,
    listeningProfile: {
      topGenres: genres.slice(0, 5),
      distinctGenreCount: genres.length,
      classifiedTrackShare: totalTracks === 0 ? 0 : classifiedTrackKeys.size / totalTracks,
      unknownTrackShare: totalTracks === 0 ? 0 : unknownTrackKeys.size / totalTracks
    }
  });
}
