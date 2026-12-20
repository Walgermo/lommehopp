// Half-width and half-depth of the two wooded ridges. Their tapered
// ends let a skier who holds a straight line brush past on either side.
export const ISLANDS = [
  { x: 1, s: 101, w: 4, d: 19 },
  { x: -1, s: 241, w: 4.2, d: 17 },
]

// The snow banks begin a few metres before the stone. Project lateral
// motion onto the approaching edge, retaining control to steer away.
export function skimBank(r, beforeX) {
  for (const hill of ISLANDS) {
    const t = 1 - Math.abs(r.s - hill.s) / (hill.d + 3)
    if (t <= 0) continue
    const radius = t * (hill.w + 0.78)
    const side = beforeX < hill.x ? -1 : 1
    if ((r.x - hill.x) * side >= radius) continue
    r.x = hill.x + side * radius
    const edgeSpeed = (r.v * (hill.w + 0.78)) / (hill.d + 3)
    const along = r.s < hill.s ? edgeSpeed : -edgeSpeed
    if (along - r.vx * side > 4) r.shock = Math.max(r.shock, 0.36)
    r.vx = side * Math.max(along, r.vx * side)
  }
}
