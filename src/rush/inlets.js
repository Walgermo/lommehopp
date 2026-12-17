// Sample the actual collision polyline so the visual shortcut follows the daily seed.
export function inletBuoys(course) {
  const buoys = []
  for (const sign of [-1, 1]) {
    let x = sign * 7
    for (let p = 7.5; p <= 22; p += 0.5) {
      if (course.iceEdge(sign * p) < course.iceEdge(x)) x = sign * p
    }
    for (const edge of [x - 3, x + 3]) {
      // Keep the entire float in open water even on steep, jagged edges.
      const s = Math.max(...[-1, -0.5, 0, 0.5, 1].map((dx) => course.iceEdge(edge + dx))) + 1
      buoys.push({ x: edge, s })
    }
  }
  return buoys
}
