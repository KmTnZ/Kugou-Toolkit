import { normalizePlaylist } from "../domain/playlist.js";

function safeFilename(value) {
  return value
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "playlist";
}

export function exportPlaylist(input, format = "json") {
  const playlist = normalizePlaylist(input);

  if (format === "json") {
    return JSON.stringify({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      playlist: {
        name: playlist.name,
        description: playlist.description,
        provider: playlist.provider,
        sourceId: playlist.sourceId,
        creator: playlist.creator,
        coverUrl: playlist.coverUrl,
        sourceUrl: playlist.sourceUrl,
        createTime: playlist.createTime,
        playCount: playlist.playCount,
        reportedTrackCount: playlist.reportedTrackCount,
        tags: playlist.tags,
        retrieval: playlist.retrieval,
        tracks: playlist.tracks
      }
    }, null, 2);
  }

  if (format === "txt") {
    const lines = [
      playlist.name,
      "=".repeat(Math.min(playlist.name.length, 60)),
      `Tracks: ${playlist.trackCount}`,
      ""
    ];
    playlist.tracks.forEach((track, index) => {
      const artistLine = track.artists.length ? track.artists.join(", ") : "Unknown Artist";
      lines.push(`${index + 1}. ${track.title} — ${artistLine}`);
    });
    return lines.join("\n");
  }

  throw new TypeError('Unsupported export format. Use "txt" or "json".');
}

export function exportAnalysis(analysis, format = "json") {
  if (!analysis || !Array.isArray(analysis.playlists) || !Array.isArray(analysis.pairwise)) {
    throw new TypeError("A valid playlist analysis result is required.");
  }

  if (format === "json") {
    return JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), analysis }, null, 2);
  }

  if (format === "txt") {
    const lines = [
      "Playlist Analysis",
      "=================",
      `Playlists: ${analysis.playlistCount}`,
      `Unique tracks: ${analysis.totalUniqueTrackCount}`,
      `Repeated entries: ${analysis.duplicateEntryCount}`,
      "",
      "Playlist Summary",
      "----------------"
    ];
    for (const playlist of analysis.playlists) {
      lines.push(`${playlist.name}: ${playlist.uniqueTrackCount} unique tracks, ${playlist.duplicateEntryCount} repeated entries`);
    }
    lines.push("", "Pairwise Comparison", "-------------------");
    for (const pair of analysis.pairwise) {
      const left = analysis.playlists.find((item) => item.id === pair.leftPlaylistId)?.name ?? pair.leftPlaylistId;
      const right = analysis.playlists.find((item) => item.id === pair.rightPlaylistId)?.name ?? pair.rightPlaylistId;
      lines.push(`${left} / ${right}: ${pair.sharedTrackCount} shared tracks, ${(pair.trackSimilarity * 100).toFixed(1)}% track similarity, ${pair.sharedArtistCount} shared artists`);
    }
    return lines.join("\n");
  }

  throw new TypeError('Unsupported export format. Use "txt" or "json".');
}

export function createExportFilename(name, format = "json") {
  if (!["txt", "json"].includes(format)) {
    throw new TypeError('Unsupported export format. Use "txt" or "json".');
  }
  return `${safeFilename(name)}.${format}`;
}
