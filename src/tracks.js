import { stitch, extraColumns } from './strip.js'
import { EDGE } from './jump.js'
import { slideAt } from './finish.js'
import { clamp } from './physics.js'
import { span, width, dx, flow, eject, row } from './flow.js'

// The live strip follows the sampled centreline. Each terrain tile owns
// a copy of its border, so both copies must receive the same displacement.
export function tracks(parts, nx, ny, terrain) {
  const { height, slope, ice, powder } = terrain,
    ds = 42 / ny
  const originals = new Map(),
    live = []
  let tick = 0,
    id = 0,
    clock = 0,
    last = null
  function prepare(f, x, s) {
    const axis = f.heading ?? f.yaw
    const a = row(id, x, axis, new Float32Array(width), ...slope(x, s))
    const cos = Math.max(0.66, Math.cos(axis)) / (1 + 4.25 * (f.spread || 0))
    a.base = new Float32Array(width)
    a.normal = new Float32Array(width * 2)
    a.tint = new Float32Array(width * 2)
    a.bindings = []
    a.scale = 1 / cos
    a.strength = clamp(f.sink * 47 + 0.08, 0, 1.3)
    const depth = f.sink,
      slip = f.edgeDepth || 0
    for (let i = 0; i < width; i++) {
      const u = (i - span) * dx,
        xx = x + u / cos
      // Wider soft taper so the groove walls do not form a hard triangular
      // lip where the imprint starts under the aft ski in photo mode.
      const cut = clamp((0.22 - Math.abs(u)) / 0.09)
      a.bed[i] = -cut * Math.max(0, depth + (slip * u) / 0.38)
      a.base[i] = height(xx, s)
      const [sx, sy] = slope(xx, s)
      a.normal[i * 2] = sx
      a.normal[i * 2 + 1] = sy
      a.tint[i * 2] = ice(xx, s)
      a.tint[i * 2 + 1] = powder(xx, s)
    }
    for (const side of [-1, 1]) {
      const amount = (side < 0 ? f.throwL : f.throwR) ?? depth * 0.45
      eject(a, side, 0.19 * amount * (0.91 + 0.09 * Math.sin(s * 5.78 + side)), f.v, f.shock)
    }
    function attach(part, j) {
      if (!parts[part]) return
      const geo = parts[part].geometry
      const { position: p, normal: n, color: c } = geo.attributes
      if (!originals.has(geo))
        originals.set(
          geo,
          [p, n, c, geo.index].map((attr) => attr.array.slice()),
        )
      if (terrain.endless) geo.userData.originals = originals.get(geo)
      const centre = geo.userData.origins?.[j] ?? 0
      const mid = Math.round(
        nx / 2 + ((x - centre) * (nx - extraColumns - 16)) / (terrain.jump ? 52 : 84),
      )
      const offset = j * (nx + 1) + mid - span
      if (mid <= span + 2 || mid >= nx - span - 2) return
      // Each row may be revisited on a seek. Restore its previous layout.
      const first = j * (nx + 1)
      const old = originals.get(geo)
      for (const [i, attr] of [p, n, c].entries()) {
        attr.array.set(old[i].subarray(first * 3, (first + nx + 1) * 3), first * 3)
        attr.addUpdateRange(first * 3, (nx + 1) * 3)
        attr.needsUpdate = true
      }
      a.bindings.push({ p, n, c, offset })
      // Move the reserved centre columns to the loaded edge. Copy the
      // displaced outer samples from their original uniform grid positions.
      const step = 84 / (nx - extraColumns - 16)
      if (!terrain.jump) {
        for (let col = Math.min(mid, nx / 2) - span - 2; col <= Math.max(mid, nx / 2) + span + 2; col++) {
          if (Math.abs(col - mid) <= span + 2) continue
          const xx = centre + (col - nx / 2 - (Math.sign(col - mid) * extraColumns) / 2) * step
          const u = first + col,
            [hx, hs] = slope(xx, s),
            d = Math.hypot(hx, hs, 1)
          p.setXYZ(u, xx, height(xx, s), -s)
          n.setXYZ(u, -hx / d, 1 / d, hs / d)
          c.setXYZ(u, ice(xx, s), powder(xx, s), 0)
        }
      }
      for (let i = 0; i < width; i++) p.setX(offset + i, x + ((i - span) * dx) / cos)
      // A sideways braking skid can be several times wider than a straight
      // imprint. Expand the transition before the outer vertices fold back.
      const marked = (geo.userData.trackRows ??= new Map())
      marked.set(j, mid)
      for (const side of [-1, 1]) {
        const k = side < 0 ? offset : offset + width - 1
        const end = x + (side * span * dx) / cos
        let edge = 3
        const maxEdge = (side < 0 ? mid : nx - mid) - span
        while (edge < maxEdge && side * (p.getX(k + edge * side) - end) < 0.27 * edge) edge++
        const out = p.getX(k + edge * side)
        for (let t = 1; t < edge; t++) {
          const xx = end + ((out - end) * t) / edge,
            idx = k + t * side
          const [sx, sy] = slope(xx, s),
            l = Math.hypot(sx, 1, sy)
          p.setXYZ(idx, xx, height(xx, s), -s)
          n.setXYZ(idx, -sx / l, 1 / l, sy / l)
          c.setXYZ(idx, ice(xx, s), powder(xx, s), 0)
        }
      }
      if (j > 0) stitch(geo, nx, j - 1)
      if (j < ny) stitch(geo, nx, j)
    }
    const part = 1 + Math.floor(id / ny),
      j = id % ny
    attach(part, j)
    if (!j) attach(part - 1, ny)
    return a
  }
  function draw(a) {
    // Keep eject berms outside the ski planform. Raised snow under the runners
    // reads as a white wedge cutting through the deck in close photo angles.
    const skiHalf = 0.2 * a.scale
    const levels = a.bed.map((v, i) => {
      const piled = v + a.solid[i] + a.m[i]
      const across = Math.abs(i - span) * dx * a.scale
      if (across >= skiHalf) return piled
      return Math.min(piled, Math.min(0, v) + 0.001)
    })
    for (const { p, n, c, offset } of a.bindings) {
      for (let i = 0; i < width; i++) {
        const slopeX = i === 0 || i === width - 1 ? 0 : (levels[i + 1] - levels[i - 1]) / (2 * dx * a.scale)
        const sx = a.normal[i * 2] + slopeX,
          ss = a.normal[i * 2 + 1] - slopeX * Math.tan(a.angle),
          len = Math.hypot(sx, 1, ss)
        const groom = clamp(-a.bed[i] * 15) * 0.85
        const lip = clamp((a.solid[i] + a.m[i]) * 35)
        const shade = groom + 0.27 * a.strength * (Math.abs(i - span) === 3 ? 1 : 0) - 0.17 * lip
        p.setXYZ(offset + i, a.x + (i - span) * dx * a.scale, a.base[i] + levels[i], -a.id * ds)
        n.setXYZ(offset + i, -sx / len, 1 / len, ss / len)
        c.setXYZ(offset + i, a.tint[2 * i], a.tint[2 * i + 1], shade)
      }
      for (const attr of [p, n, c]) {
        attr.addUpdateRange((offset - 2) * 3, (width + 4) * 3)
        attr.needsUpdate = true
      }
    }
  }
  function evolve() {
    if (!live.length) return
    flow(live, ds)
    while (live[0]?.age >= 36) draw(live.shift())
  }
  function move(f) {
    // Cut just behind the shovel so the tips float on undisturbed snow and the
    // groove is fully formed under the boots and tails (avoids a hard triangle
    // starting mid-ski when the photo camera looks from behind).
    if (f.air === 0 && f.sink > 0) {
      const lead = 1.18 * Math.cos(f.pitch) * (1 - (f.spread || 0))
      f = { ...f, x: f.x + Math.sin(f.yaw) * lead, s: f.s + Math.cos(f.yaw) * lead }
    }
    if (last && f.s >= last.s) {
      while (id * ds <= f.s) {
        const s = id * ds
        const t = clamp((s - last.s) / Math.max(0.000001, f.s - last.s))
        const x = last.x + (f.x - last.x) * t
        if (
          (!terrain.jump || f.took || s < EDGE - 0.01) &&
          f.air === 0 &&
          f.sink > 0.0001 &&
          (terrain.endless || Math.abs(x) < 33)
        )
          live.push(prepare(f, x, s))
        id++
      }
    } else if (!last) id = Math.max(0, Math.ceil(f.s / ds))
    if (!last || last.s <= f.s) last = f
  }
  return (r, frames, extra) => {
    let dropped = false
    for (const geo of originals.keys())
      if (geo.userData.retired) {
        originals.delete(geo)
        dropped = true
      }
    if (
      dropped &&
      live.some((row) =>
        row.bindings.some((b) => ![...originals.keys()].some((g) => g.attributes.position === b.p)),
      )
    ) {
      clock = tick = 0
      last = null
      live.length = 0
    }
    const now = r.tick + Math.floor(extra * 120)
    if (now < clock || r.tick < tick || (!r.tick && originals.size)) {
      for (const [geo, old] of originals) {
        geo.userData.trackRows?.clear()
        delete geo.userData.originals
        const { position, normal, color } = geo.attributes
        ;[position, normal, color, geo.index].forEach((attr, i) => {
          attr.array.set(old[i])
          attr.clearUpdateRanges()
          attr.needsUpdate = true
        })
      }
      originals.clear()
      live.length = 0
      tick = id = clock = 0
      last = null
    }
    if (!r.tick) return
    if (terrain.endless && r.tick - clock > 1100) {
      clock = r.tick - 1050
      last = null
      live.length = 0
    }
    for (let t = clock + 1; t <= now; t++) {
      if (t <= r.tick) move(frames[t - 1])
      else if (r.status === 'finished' && !terrain.endless) {
        const f = frames[r.tick - 1],
          dt = (t - r.tick) / 120
        move(slideAt(f, dt, terrain))
      }
      if (t % 4 === 0) evolve()
    }
    if (now !== clock) for (const a of live) draw(a)
    clock = now
    tick = r.tick
  }
}
