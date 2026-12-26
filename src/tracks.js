import { stitch, extraColumns } from './strip.js'
import { EDGE } from './jump.js'
import { slideAt } from './finish.js'
import { clamp, DT } from './physics.js'
import { powderPlunge } from './ski-motion.js'
import { span, width, dx, flow, eject, row } from './flow.js'
import { SKI_EDGE } from './track-rows.js'

// Sideways travel per unit of course distance.
const drift = (f) => {
  const slope = f.heading == null ? (f.vx || 0) / Math.max(0.1, f.v) : Math.tan(f.heading)
  return Math.max(-2.2, Math.min(2.2, slope))
}

// The live strip follows the sampled centreline. Each terrain tile owns
// a copy of its border, so both copies must receive the same displacement.
// The mesh gets the coarse shape. `rows` (src/track-rows.js) receives the
// exact profile, which the snow shader resolves per pixel.
export function tracks(parts, nx, ny, terrain, rows) {
  const { height, slope, ice, powder } = terrain,
    ds = 42 / ny
  const originals = new Map(),
    live = []
  let tick = 0,
    id = 0,
    clock = 0,
    last = null
  // Reported once per mesh row, plus the row still ahead of the shovel, so the
  // shaded track always ends exactly at the ski instead of at a vertex.
  function record(f, x, k) {
    if (!rows) return
    const slope = drift(f)
    const wide = 1 + 4.25 * (f.spread || 0)
    rows.write(k, {
      x,
      slope,
      half: SKI_EDGE * wide,
      depth: f.sink,
      edge: f.edgeDepth || 0,
      left: f.throwL ?? f.sink * 0.45,
      right: f.throwR ?? f.sink * 0.45,
      hard: f.hard || 0,
      deep: f.deep || 0,
      skid: f.skid || 0,
    })
  }
  // Both tiles at a seam consume these samples before the next row starts.
  const normal = new Float32Array(width * 2),
    tint = new Float32Array(width * 2)
  // Only retire rows after their final mesh write. Never retain tile buffers.
  const spare = []
  function recycle(a) {
    a.bindings.length = 0
    if (spare.length < 192) spare.push(a)
  }
  function acquire(x, axis, sx, ss) {
    const a = spare.pop()
    if (!a) {
      const fresh = row(id, x, axis, new Float32Array(width), sx, ss)
      fresh.base = new Float32Array(width)
      fresh.bindings = []
      return fresh
    }
    a.id = id
    a.x = x
    a.angle = axis
    a.dxSlope = sx
    a.dsSlope = ss
    a.age = 0
    // prepare overwrites every bed and base sample, including the edges.
    a.m.fill(0)
    a.u.fill(0)
    a.v.fill(0)
    a.solid.fill(0)
    a.dm.fill(0)
    a.du.fill(0)
    a.dv.fill(0)
    return a
  }
  function clearLive() {
    while (live.length) recycle(live.pop())
  }
  function prepare(f, x, s) {
    const axis = f.heading ?? f.yaw
    const a = acquire(x, axis, ...slope(x, s))
    const cos = Math.max(0.66, Math.cos(axis)) / (1 + 4.25 * (f.spread || 0))
    a.scale = 1 / cos
    const depth = f.sink,
      slip = f.edgeDepth || 0
    for (let i = 0; i < width; i++) {
      const u = (i - span) * dx,
        xx = x + u / cos
      // One column of taper: the shader draws the wall itself.
      const cut = clamp((0.24 - Math.abs(u)) / 0.06)
      a.bed[i] = -cut * Math.max(0, depth + (slip * u) / 0.38)
      a.base[i] = height(xx, s)
      const [sx, sy] = slope(xx, s)
      normal[i * 2] = sx
      normal[i * 2 + 1] = sy
      tint[i * 2] = ice(xx, s)
      tint[i * 2 + 1] = powder(xx, s)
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
      a.bindings.push({ p, offset })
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
      // Only the snow height evolves. The full row update above already
      // includes the undisturbed slope and tint used by the snow shader.
      for (let i = 0; i < width; i++) {
        const sx = normal[i * 2],
          ss = normal[i * 2 + 1],
          len = Math.hypot(sx, 1, ss)
        p.setX(offset + i, x + ((i - span) * dx) / cos)
        n.setXYZ(offset + i, -sx / len, 1 / len, ss / len)
        c.setXYZ(offset + i, tint[2 * i], tint[2 * i + 1], 0)
      }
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
  // Drawn height of the thrown snow. The simulation keeps the volume in a cell
  // or two, a cliff that stretches every surface detail on it. Slump it to an
  // angle loose snow can hold.
  const heap = new Float32Array(width),
    slump = new Float32Array(width),
    levels = new Float32Array(width)
  function bank(a) {
    for (let i = 0; i < width; i++) {
      const h = a.solid[i] + a.m[i]
      heap[i] = h / (1 + h / 0.045)
    }
    for (let k = 0; k < 3; k++) {
      for (let i = 1; i < width - 1; i++) slump[i] = 0.25 * (heap[i - 1] + heap[i + 1]) + 0.5 * heap[i]
      heap.set(slump)
    }
    return heap
  }
  function draw(a) {
    // Keep eject berms outside the ski planform. Raised snow under the runners
    // reads as a white wedge cutting through the deck in close photo angles.
    const skiHalf = SKI_EDGE * a.scale
    const mound = bank(a)
    for (let i = 0; i < width; i++) {
      const v = a.bed[i]
      const piled = v + mound[i]
      const across = Math.abs(i - span) * dx * a.scale
      levels[i] = across >= skiHalf ? piled : Math.min(piled, Math.min(0, v) + 0.001)
    }
    for (const { p, offset } of a.bindings) {
      for (let i = 0; i < width; i++)
        p.setXYZ(offset + i, a.x + (i - span) * dx * a.scale, a.base[i] + levels[i], -a.id * ds)
      p.addUpdateRange((offset - 2) * 3, (width + 4) * 3)
      p.needsUpdate = true
    }
  }
  function evolve() {
    if (!live.length) return
    flow(live, ds)
    while (live[0]?.age >= 36) {
      const a = live.shift()
      draw(a)
      recycle(a)
    }
  }
  const touching = (f, x, s) =>
    (!terrain.jump || f.took || s < EDGE - 0.01) &&
    f.air === 0 &&
    f.sink > 0.0001 &&
    (terrain.endless || Math.abs(x) < 33)
  let hit = null,
    flight = 0
  function move(f) {
    if (!last || f.air || f.heading != null) hit = null
    else if (!terrain.jump && f.snowContact === 'landing' && last.flight > 0.5) {
      hit = f
      flight = last.flight
    }
    // Cut just behind the shovel so the tips float on undisturbed snow and the
    // groove is fully formed under the boots and tails (avoids a hard triangle
    // starting mid-ski when the photo camera looks from behind).
    if (f.air === 0 && f.sink > 0) {
      const lead = 1.18 * Math.cos(f.pitch) * (1 - (f.spread || 0))
      const reach = Math.cos(f.yaw) * lead
      f = { ...f, x: f.x + Math.sin(f.yaw) * lead, s: f.s + reach }
      if (hit) {
        // A row is written only once, by the shovel. Sample the load when
        // the binding will reach it. The first sweep spans the whole shovel,
        // from contact to peak load, so give it the average depression.
        const elapsed = (f.tick - hit.tick) * DT
        const delay = Math.min(0.068, reach / Math.max(1, f.v))
        const crush = powderPlunge(hit, elapsed + delay, flight) * (elapsed === 0 ? 0.5 : 1)
        if (!crush) hit = null
        else {
          // Half the extra depth compacts in place. Split the loose half
          // between the berms without changing the simulated edge bias.
          f.throwL = (f.throwL ?? f.sink * 0.45) + crush * 0.5
          f.throwR = (f.throwR ?? f.sink * 0.45) + crush * 0.5
          f.sink += crush
        }
      }
    }
    if (last && f.s >= last.s) {
      while (id * ds <= f.s) {
        const s = id * ds
        const t = clamp((s - last.s) / Math.max(0.000001, f.s - last.s))
        const x = last.x + (f.x - last.x) * t
        if (touching(f, x, s)) {
          record(f, x, id)
          live.push(prepare(f, x, s))
        } else rows?.clear(id)
        id++
      }
      // Run the shaded track on to the shovel itself.
      const ahead = id * ds - f.s
      const x = f.x + drift(f) * ahead
      if (touching(f, x, id * ds)) {
        record(f, x, id)
        if (rows) rows.head.value = f.s
      } else if (rows) {
        rows.clear(id)
        rows.head.value = 1e6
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
      clearLive()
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
      clearLive()
      rows?.reset()
      tick = id = clock = 0
      last = null
    }
    if (!r.tick) return
    if (terrain.endless && r.tick - clock > 1100) {
      clock = r.tick - 1050
      last = null
      clearLive()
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
