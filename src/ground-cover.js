// One small cluster per occupied patch, seeded by immutable obstacle
// coordinates, without consuming the loose-prop random stream.
export function coverSites(terrain, trees, rocks) {
  const sites = new Map(),
    occupied = new Set()
  for (const anchors of [trees, rocks])
    for (const [x, , z, r, h] of anchors) {
      const s = -z,
        side = Math.sign(x - terrain.center(s))
      if (!side || s < 0 || s > terrain.LENGTH - 15) continue
      const phase = x * 37.22 + s * 15.91 + (terrain.seed || 0)
      const radius = anchors === rocks ? r * 1.04 : Math.min(h * 0.24, Math.max(0.5, r * 1.3))
      let best = 0,
        site
      for (let k = 0; k < 5; k++) {
        const angle = phase + k * 2.4
        const u = x + radius * Math.cos(angle),
          v = s + radius * Math.sin(angle)
        const lateral = (u - terrain.center(v)) * side
        if (
          lateral < (terrain.jump ? 4.2 : 2.6) ||
          lateral > 11 ||
          Math.floor(s / 16) !== Math.floor(v / 16) ||
          terrain.ice?.(u, v) > 0.1
        )
          continue
        const [dx, ds] = terrain.slope(u, v)
        const score = 1.15 - 0.45 * Math.abs(dx) - 0.28 * Math.abs(ds) + 0.24 * Math.sin(angle)
        if (score > best) {
          best = score
          site = [u, v]
        }
      }
      if (!site) continue
      const cell = site.map((q) => Math.floor(q / 1.8)).join('/')
      if (occupied.has(cell)) continue
      occupied.add(cell)
      const key = side * (1 + Math.floor(s / 16))
      if (!sites.has(key)) sites.set(key, [])
      sites.get(key).push(site)
    }
  return (x, s) => sites.get(Math.sign(x - terrain.center(s)) * (1 + Math.floor(s / 16)))?.pop()
}
