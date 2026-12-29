// Scenery only, beyond the race surface at ±67. The Blender log walls are
// 4.29 units wide and the foundation extends four units below their sill.
export const chalets = [
  [-79, 158, 2.05, 0.73],
  [79, 426, 1.95, -0.68],
  [-79, 724, 1.8, 0.71],
]

// The outer snow mesh gets coarser as it climbs the ridge. Include the
// vertices on both sides of each footprint before blending back to snow.
export function seatChalets(terrain) {
  const sites = chalets.map(([x, s]) => ({ x, s, floor: terrain(x, s) }))
  return (x, s) => {
    const ground = terrain(x, s)
    if (Math.abs(x) <= 67) return ground
    for (const site of sites) {
      const t = Math.max((Math.abs(x - site.x) - 8) / 4, (Math.abs(s - site.s) - 7) / 10)
      if (t >= 1) continue
      if (t <= 0) return site.floor
      return site.floor + (ground - site.floor) * t * t * (3 - 2 * t)
    }
    return ground
  }
}
