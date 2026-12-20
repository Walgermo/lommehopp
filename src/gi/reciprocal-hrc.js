// Independent scalar 2D bake, based on the published idea of symmetric
// up/down merges (https://orionreed.github.io/radiance/reciprocal-hrc/).
// Every ray belongs to a dyadic strip. Its two outgoing radiances L,R
// and transmission T compose in series. The reverse pass accumulates
// the derivative of *pair* energy, so A lights B exactly as B lights A.
// Each axial sweep covers 90 degrees in both directions.
export function irradiance(n, emission, opacity) {
  return createSolver(n)(emission, opacity)
}

// Keep the scratch pyramid for the duration of one course load.
export function createSolver(n) {
  if (!Number.isInteger(n) || n < 2 || n & (n - 1)) throw new RangeError('Expected a power-of-two grid size')
  const layers = []
  for (let span = 1; span <= n; span *= 2) {
    const size = ((n * n) / span) * (2 * span + 1)
    const field = () => new Float64Array(size)
    layers.push({
      span,
      L: field(),
      R: field(),
      T: field(),
      a: field(),
      b: field(),
      weight: new Float64Array(2 * span + 1),
    })
  }
  return function solve(emission, opacity) {
    if (emission.length !== n * n || opacity.length !== n * n)
      throw new RangeError('Expected square radiance and opacity grids')
    const light = new Float64Array(n * n)
    for (const transpose of [false, true]) {
      const leaf = layers[0]
      for (const layer of layers) {
        layer.a.fill(0)
        layer.b.fill(0)
        layer.weight.fill(0)
      }
      const pixel = (x, y) => (transpose ? x * n + y : y * n + x)
      for (let x = 0; x < n; x++)
        for (let y = 0; y < n; y++) {
          const p = pixel(x, y)
          for (let k = 0; k < 3; k++) {
            const i = (3 * x + k) * n + y
            leaf.L[i] = leaf.R[i] = emission[p]
            // The unlit border absorbs rays crossing the periodic row index.
            leaf.T[i] = y === 0 || y === n - 1 ? 0 : 1 - opacity[p]
          }
        }
      function merge(level, reverse) {
        const p = layers[level],
          c = layers[level - 1],
          h = c.span
        for (let d = -p.span; d <= p.span; d++) {
          const slope = d + p.span
          const count = d % 2 === 0 ? 1 : 2
          // Odd offsets have two half-grid paths with equal probability.
          for (let branch = 0; branch < count; branch++) {
            const u = Math.floor(d / 2) + branch,
              v = d - u
            const weight = p.weight[slope] / count
            if (reverse) {
              c.weight[u + h] += weight * 0.5
              c.weight[v + h] += weight * 0.5
            }
            for (let x = 0; x < n; x += p.span) {
              const top = ((x / p.span) * p.weight.length + slope) * n
              const left = ((x / h) * c.weight.length + u + h) * n
              const right = ((x / h + 1) * c.weight.length + v + h) * n
              for (let y = 0; y < n; y++) {
                const i = top + y,
                  j = left + y,
                  k = right + ((y + u) & (n - 1))
                if (!reverse) {
                  // First contribution replaces the previous axis.
                  if (!branch) p.L[i] = p.R[i] = p.T[i] = 0
                  p.L[i] += (c.L[j] + c.T[j] * c.L[k]) / count
                  p.R[i] += (c.R[k] + c.T[k] * c.R[j]) / count
                  p.T[i] += (c.T[j] * c.T[k]) / count
                } else {
                  c.a[j] += p.a[i] / count
                  c.b[j] += (p.b[i] * c.T[k]) / count + weight * c.L[k]
                  c.a[k] += (p.a[i] * c.T[j]) / count + weight * c.R[j]
                  c.b[k] += p.b[i] / count
                }
              }
            }
          }
        }
      }
      for (let i = 1; i < layers.length; i++) merge(i, false)
      const top = layers.at(-1)
      for (let d = -n; d <= n; d++) {
        const m = d / n
        // Crofton line measure in slope/intercept coordinates.
        top.weight[d + n] = (Math.abs(d) === n ? 0.5 : 1) / (2 * Math.PI * n * (1 + m * m) ** 1.5)
      }
      for (let i = layers.length - 1; i > 0; i--) merge(i, true)
      for (let x = 0; x < n; x++)
        for (let y = 0; y < n; y++)
          for (let k = 0; k < 3; k++) {
            const i = (3 * x + k) * n + y
            light[pixel(x, y)] += leaf.a[i] + leaf.b[i]
          }
    }
    return light
  }
}
