const VENN_COLORS = ["#9b86ff", "#ffb779", "#66d8c1", "#ff829b", "#79b9ff", "#d7a2ff", "#a8d978", "#f0d36d", "#79d9d9", "#e6a2d7"];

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
