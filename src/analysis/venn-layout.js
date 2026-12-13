const VENN_COLORS = ["#9b86ff", "#ffb779", "#66d8c1", "#ff829b", "#79b9ff", "#d7a2ff", "#a8d978", "#f0d36d", "#79d9d9", "#e6a2d7"];

/**
 * Build the complete canvas configuration for the selected playlist sets.
 * Never cap the list of sets here: the canvas layout handles arbitrary counts.
 */
export function createVennDiagramConfig(result) {
  const ids = result.playlists.map((playlist) => playlist.id);
  const names = result.playlists.map((playlist) => playlist.name);
  const selectedIds = new Set(ids);
  const groupsByMembership = new Map();

  result.vennGroups.forEach((group) => {
    const playlistIds = group.playlistIds.filter((id) => selectedIds.has(id));
    const key = playlistIds.slice().sort().join("|");
    if (!groupsByMembership.has(key)) {
      groupsByMembership.set(key, { playlistIds, trackCount: 0 });
    }
    groupsByMembership.get(key).trackCount += group.trackCount;
  });

  return {
    ids,
    names,
    groups: [...groupsByMembership.values()].filter((group) => group.trackCount > 0)
  };
}

/**
 * Classify a geometric circle-membership region using actual playlist data.
 * A region inside one or more circles but absent from the exact membership
 * groups is an empty intersection, not an implied track collection.
 */
export function getVennRegionInfo(members, groups) {
  if (!members?.length) return { isInside: false, isEmpty: false, trackCount: 0 };
  const key = members.slice().sort().join("|");
  const group = groups.find((item) => item.playlistIds.slice().sort().join("|") === key);
  return {
    isInside: true,
    isEmpty: !group || group.trackCount <= 0,
    trackCount: group?.trackCount || 0
  };
}


/**
 * Arrange four or more playlist sets in a compact radial Euler-style layout.
 * The geometry is intentionally a visual overview; exact track membership
 * remains sourced from analysis.vennGroups, not inferred from circle area.
 */
export function createVennCircleLayout(ids, names) {
  const count = ids.length;
  if (count < 4) throw new RangeError("Radial Venn layout requires at least four sets.");

  const centerX = 400;
  const centerY = 300;
  const radius = count <= 4 ? 178 : count <= 6 ? 162 : count <= 8 ? 145 : count <= 10 ? 130 : 116;
  const orbit = count <= 4 ? 88 : count <= 6 ? 104 : count <= 8 ? 120 : count <= 10 ? 136 : 150;
  const startAngle = -Math.PI / 2;

  return ids.map((id, index) => {
    const angle = startAngle + (Math.PI * 2 * index) / count;
    return {
      id,
      x: centerX + Math.cos(angle) * orbit,
      y: centerY + Math.sin(angle) * orbit,
      r: radius,
      name: names[index] || `Playlist ${index + 1}`,
      color: VENN_COLORS[index % VENN_COLORS.length]
    };
  });
}
