// A snow-covered deck follows the grade of the existing lower shortcut.
// Blend slightly across the portals so network interpolation never gates audio.
export function shelterAt(g, x, s) {
  if (!g || !g.covered) return 0
  const d = Math.min(s - g.entry, g.exit - s, 2 * (g.halfWidth - Math.abs(x - g.x)))
  const t = Math.max(0, Math.min(1, (d + 1) / 3))
  return t * t * (3 - 2 * t)
}

export function roofLine(g, height) {
  const start = height(g.x, g.entry)
  const grade = (height(g.x, g.exit) - start) / (g.exit - g.entry)
  let top = start + 5.4
  for (let s = g.entry; s <= g.exit; s += 2) {
    for (const dx of [-g.halfWidth, 0, g.halfWidth]) {
      top = Math.max(top, height(g.x + dx, s) - grade * (s - g.entry) + 4.9)
    }
  }
  return { angle: Math.atan(grade), eave: (s) => top + grade * (s - g.entry) }
}
