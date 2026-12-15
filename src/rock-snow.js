import { clamp } from './physics.js'

const N = 64,
  slots = 4
const { min, max } = Math

// Each struck rock gets a patch of the atlas. Stereographic coordinates
// keep the sides of the cap usable, even on tall, narrow boulders.
// R = fraction cut into the cap, G = loose rim. No changes to the rigid
// collider used for scoring. A replay rebuilds the field from the contacts.
export function rockSnow(terrain) {
  const pixels = new Uint8Array(N * N * slots * 2)
  const centres = new Float32Array(slots * 4)
  const patches = []
  let dirty = false

  function patch(hit) {
    const [x, s, , r, h] = hit
    const found = patches.find((p) => p.x === x && p.s === s)
    if (found || patches.length === slots) return found
    const index = patches.length
    const y = terrain.height(x, s) - 0.16
    const cells = []
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const a = (2 * i + 1) / N - 1,
          b = (2 * j + 1) / N - 1
        const k = 2 / (1 + a * a + b * b)
        const up = k - 1
        if (up < 0.22) continue
        const px = x + a * k * r,
          py = y + up * h * 0.92,
          pz = -s + b * k * r

        const depth = min(0.16, 0.16 * h) * clamp((up - 0.22) / 0.35)
        const area = ((2 * k * r) / N) ** 2
        cells.push({ x: px, y: py, z: pz, volume: depth * area, id: 2 * ((index * N + j) * N + i) })
      }
    const p = { x, s, cells }
    patches.push(p)
    centres.set([x, -s, index, 1], index * 4)
    return p
  }

  function strike(hit, point, normal, velocity, radius, metal) {
    if (hit?.[2] !== 'rock' || normal.y < -0.05) return
    const incoming = -velocity.dot(normal)
    const tangent = velocity.clone().addScaledVector(normal, incoming)
    const slip = tangent.length()
    // Shear strips a narrow streak, while an inward blow breaks a wider plug.
    const load = max(0, incoming) + (metal ? 0.28 : 0.14) * slip
    if (incoming < -0.3 || load < 0.48) return
    // A brush on bare granite below the snow line cannot lift the cap.
    // A hard blow can shake the overhanging lip immediately above it.
    if (point.y - radius * normal.y < terrain.height(hit[0], hit[1]) - 0.16 + 0.23 * hit[4] && load < 3)
      return
    const rock = patch(hit)
    if (!rock) return
    const force = clamp(load / 10)
    const reach = radius + 0.07 + 0.48 * force
    const center = point.clone().addScaledVector(normal, -radius)
    const stretch = min(0.88, slip * 0.08)
    const dir = tangent.clone().normalize()
    let volume = 0,
      x = 0,
      y = 0,
      z = 0
    for (const cell of rock.cells) {
      const dx = cell.x - center.x,
        dy = cell.y - center.y,
        dz = cell.z - center.z
      const along = dx * dir.x + dy * dir.y + dz * dir.z
      const d = (dx * dx + dy * dy + dz * dz - stretch * along * along) / (reach * reach)
      if (d > 1.4) continue
      cell.buried ??= cell.y <= terrain.height(cell.x, -cell.z)
      if (cell.buried) continue
      const i = cell.id
      const cut = Math.round(255 * clamp((1 - d) * (0.18 + 1.55 * force)))
      // Place a low lip of displaced snow outside the compressed area.
      const rim = Math.round(255 * force * max(0, 1 - Math.abs(d - 0.94) * 3))
      if (rim > pixels[i + 1] && !pixels[i]) {
        pixels[i + 1] = rim
        dirty = true
      }
      const delta = cut - pixels[i]
      if (delta <= 0) continue
      const removed = (cell.volume * delta) / 255
      volume += removed
      x += removed * cell.x
      y += removed * cell.y
      z += removed * cell.z
      pixels[i] = cut
      if (cut > 80) pixels[i + 1] = 0
      dirty = true
    }
    if (!volume) return
    // The outer fringe is packed rather than ejected. The remainder is
    // sampled once per contact, never once per displayed frame.
    return {
      pos: center.set(x / volume, y / volume, z / volume),
      n: normal,
      v: tangent,
      volume: volume * 0.72,
      hit,
      force,
    }
  }
  return {
    N,
    slots,
    pixels,
    centres,
    strike,
    flush() {
      const changed = dirty
      dirty = false
      return changed
    },
    reset() {
      if (!patches.length) return
      patches.length = 0
      centres.fill(0)
      pixels.fill(0)
      dirty = true
    },
  }
}
