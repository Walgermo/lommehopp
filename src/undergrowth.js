import { detailEnabled } from './gpu/detail-policy.js'
import { coverSites } from './ground-cover.js'
import { looseObjects, pebbleFlight, scatter } from './loose.js'
import * as T from 'three/webgpu'
import { rng } from './alpine.js'
const { sin, cos, PI } = Math
const v = (...xyz) => new T.Vector3(...xyz)

// Batched detail in 16-unit strips. Only the nearest strips are submitted.
// Loose objects share each strip but only their vertices move on contact.
export function undergrowth(scene, terrain, trees, rocks = []) {
  const cover = detailEnabled('placement') && coverSites(terrain, trees, rocks)
  const rnd = rng(7433),
    { height, slope, center } = terrain
  const groups = new Map()
  const loose = looseObjects()
  function movable(x, s, first, radius, lift, pebble = false) {
    const tile = geo
    const from = first / 3,
      to = geo.positions.length / 3
    const base = height(x, s) + lift
    const point = v()
    const q = new T.Quaternion(), angles = new T.Euler()
    let normals
    loose.register({
      x,
      s,
      w: radius,
      h: lift * 2,
      draw(t, side, power) {
        const { dx, ds, lift: rise, spin } = pebble
          ? pebbleFlight(t, side, power, x, s, height)
          : scatter(t, side, power)
        const { position: pos, normal } = tile.attributes
        normals ??= normal.array.slice(from * 3, to * 3)
        const y = height(x + dx, s + ds) + lift + rise
        q.setFromEuler(angles.set(spin, spin * 0.78, 0))
        for (let i = from; i < to; i++) {
          point.fromArray(tile.positions, i * 3)
          if (t) {
            point.set(point.x - x, point.y - base, point.z + s).applyQuaternion(q)
            point.set(point.x + x + dx, point.y + y, point.z - s - ds)
          }
          pos.setXYZ(i, point.x, point.y, point.z)
          point.fromArray(normals, (i - from) * 3).applyQuaternion(q)
          normal.setXYZ(i, point.x, point.y, point.z)
        }
        // A strip can contain thousands of static needles. Keep a single
        // pending span per stream, including resets while the strip is hidden.
        for (const attr of [pos, normal]) {
          const pending = attr.updateRanges[0]
          const start = pending ? Math.min(first, pending.start) : first
          const end = pending ? Math.max(to * 3, pending.start + pending.count) : to * 3
          attr.clearUpdateRanges()
          attr.addUpdateRange(start, end - start)
          attr.needsUpdate = true
        }
      },
    })
  }
  const col = new T.Color()
  const mat = new T.MeshStandardMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    roughness: 0.74,
  })
  let geo
  function start(s) {
    const index = Math.floor(s / 16)
    if (!groups.has(index)) groups.set(index, { positions: [], tints: [] })
    geo = groups.get(index)
  }
  function tri(a, b, c, rgb, k = 1) {
    geo.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    col.setHex(rgb).multiplyScalar(k)
    for (const l of [0.78, 1, 1.12]) geo.tints.push(col.r * l, col.g * l, col.b * l)
  }
  function stick(a, b, r, tip, rgb, cap = false) {
    const axis = b.clone().sub(a).normalize()
    const right = v(0, 1, 0.012).cross(axis).normalize(),
      up = axis.clone().cross(right)
    let x, y
    for (let i = 0; i <= 5; i++) {
      const t = i * PI * 0.4
      const dir = right.clone().multiplyScalar(cos(t)).addScaledVector(up, sin(t))
      const p = a.clone().addScaledVector(dir, r),
        q = b.clone().addScaledVector(dir, tip)
      if (i) {
        const tint = cap && dir.y > 0.3 ? 0xddeafa : rgb
        tri(x, y, p, tint)
        if (tip) tri(p, y, q, tint)
      }
      x = p
      y = q
    }
  }
  // Helical imbricated scales, after glsl-studies plants/03_pine_cone.
  function cone(x, s) {
    const a = rnd() * 6.28,
      [dx, ds] = slope(x, s)
    const axis = v(cos(a), cos(a) * dx + sin(a) * ds, -sin(a)).normalize()
    const radial = axis
      .clone()
      .cross(v(0, 1, 0))
      .normalize()
    const up = radial.clone().cross(axis)
    const p = v(x, height(x, s) + 0.065, -s)
    stick(p.clone().addScaledVector(axis, -0.4), p.clone().addScaledVector(axis, 0.4), 0.128, 0.055, 0x4c3020)
    for (let i = 0; i < 74; i++) {
      const k = i / 74,
        theta = i * 2.399963
      const dir = up.clone().multiplyScalar(cos(theta)).addScaledVector(radial, sin(theta))
      const edge = dir.clone().cross(axis)
      const radius = 0.18 * Math.sqrt(4 * k * (1 - k)) * (1.2 - 0.61 * k)
      const root = p
        .clone()
        .addScaledVector(axis, k * 0.82 - 0.42)
        .addScaledVector(dir, radius * 0.42)
      const outer = root
        .clone()
        .addScaledVector(dir, 0.044 + radius * 0.51)
        .addScaledVector(axis, 0.105)
      // A rounded woody shield: raised umbo, pale worn rim, snow on top.
      const w = 0.035 + radius * 0.13
      const rim = [
        [root, 0, 0],
        [outer, -0.8, 0],
        [outer, -0.66, 0.032],
        [outer, 0, 0.054],
        [outer, 0.66, 0.032],
        [outer, 0.8, 0],
      ].map(([p, u, t]) =>
        p
          .clone()
          .addScaledVector(edge, u * w)
          .addScaledVector(axis, t)
          .addScaledVector(dir, t * 0.45),
      )
      const umbo = outer.clone().addScaledVector(dir, 0.026).addScaledVector(axis, 0.004)
      const hue = dir.y > 0.68 && rnd() > 0.54 ? 0xe6f4fd : 0x8a5732
      const tone = 0.62 + rnd() * 0.36
      for (let j = 0; j < rim.length; j++) tri(umbo, rim[j], rim[(j + 1) % rim.length], hue, tone)
    }
  }
  // Static grass, as model makers plant it: a dense clump of thin, bowed
  // fibres rising from one point, with the oldest blades bent to the snow.
  function tuft(x, s, tall, count) {
    const root = v(x, height(x, s) - 0.02, -s)
    const lean = rnd() * 6.28
    for (let i = 0; i < count; i++) {
      const a = 2.4 * i + rnd()
      const out = v(cos(a), 0, sin(a))
      const h = tall * (0.5 + 0.5 * rnd())
      const spread = h * (0.16 + 0.5 * (i / count) ** 2)
      const w = v(-sin(a), 0, cos(a)).multiplyScalar(0.0085 + 0.006 * rnd())
      const foot = root.clone().addScaledVector(out, 0.045 * rnd())
      const bend = foot.clone().addScaledVector(out, spread * 0.36).add(v(0, h * 0.62, 0))
      const tip = foot
        .clone()
        .addScaledVector(out, spread)
        .add(v(0.05 * cos(lean), h * (0.96 - 0.22 * (i / count)), 0.05 * sin(lean)))
      const hue = i % 7 === 3 ? 0xd9e6ea : i % 3 ? 0xb19a5c : 0x8c7a43
      const [a0, a1] = [foot.clone().sub(w), foot.clone().add(w)]
      const [b0, b1] = [bend.clone().addScaledVector(w, -0.8), bend.clone().addScaledVector(w, 0.8)]
      tri(a0, a1, b1, hue, 0.72)
      tri(a0, b1, b0, hue, 0.86)
      tri(b0, b1, tip, hue, 1)
    }
  }
  function needles(base, axis, scale) {
    // Cluster needles around a single growing shoot, with a waxed tip.
    const up = v(0, 1, 0),
      side = up.clone().cross(axis).normalize()
    for (let i = 0; i < 29; i++) {
      const t = i / 29,
        a = 2.4 * i + 0.42 * rnd()
      const p = base.clone().addScaledVector(axis, t * scale)
      const di = up.clone().multiplyScalar(cos(a)).addScaledVector(side, sin(a))
      const b = p
        .clone()
        .addScaledVector(di, scale * (0.16 + 0.25 * rnd()))
        .addScaledVector(axis, scale * 0.26)
      tri(
        p,
        p.clone().addScaledVector(axis, scale * 0.058),
        b,
        di.y > 0.35 ? 0xbcd2d5 : rnd() < 0.45 ? 0x405a40 : 0x1c3c31,
      )
    }
  }
  for (const [x, y, z, w, h] of trees) {
    const s = -z
    if (Math.abs(x - center(s)) > 16 || s > (terrain.jump ? 105 : terrain.LENGTH + 16)) continue
    start(s)
    for (let i = 0; i < 4; i++) {
      const a = i * 2.4 + s
      const root = v(x, y + Math.min(h * 0.21, 2.67) * (0.61 + rnd() * 0.55), z)
      const axis = v(cos(a), -0.42 + rnd() * 0.62, sin(a)).normalize()
      const base = root.clone().addScaledVector(axis, 0.036 * w)
      const end = base.clone().addScaledVector(axis, 0.44 + rnd() * 0.68)
      stick(base, end, 0.061, 0.013, 0x564033, true)
      if (i === 1) continue
      for (let j = -1; j <= 1; j++) {
        const twig = axis.clone().applyAxisAngle(v(0, 1, 0), j * 0.54)
        const p = end.clone().addScaledVector(axis, -0.29 * Math.abs(j))
        const tip = p.clone().addScaledVector(twig, 0.59)
        stick(p, tip, 0.039, 0.002, 0x61452d, true)
        needles(p, twig, 0.68)
        if (j === 0) {
          // Pendant rime under the snow lip.
          for (let k = 0; k < 3; k++) {
            const a = p.clone().addScaledVector(twig, k * 0.09)
            stick(a, a.clone().add(v(0.012, -0.07 - 0.27 * rnd(), 0)), 0.033, 0, 0xbad9ef)
          }
        }
      }
    }
  }
  for (
    let i = 0;
    i < (terrain.jump ? 68 : terrain.free ? Math.floor((terrain.LENGTH - terrain.treeline) / 1.76) : 244);
    i++
  ) {
    const s = (terrain.treeline || 0) + i * (terrain.jump ? 1.46 : 1.76) + rnd()
    const x = center(s) + (i % 2 ? 1 : -1) * ((terrain.jump ? 3.25 : 1.68) + rnd() * 8.6)
    // Swept clean around the finish line, where the slow motion lingers.
    if (!terrain.jump && !terrain.free && s > terrain.LENGTH - 14 && Math.abs(x - center(s)) < 6) continue
    start(s)
    if (i % 5 === 1) {
      const first = geo.positions.length
      cone(x, s)
      movable(x, s, first, 0.34, 0.145)
    }
    const site = cover && cover(x, s)
    for (let k = 0; k < 8; k++) {
      const a = rnd() * 6.28
      const X = (site ? site[0] : x) + (rnd() - 0.5) * (site ? 0.79 : 1.3),
        S = (site ? site[1] : s) + (rnd() - 0.5) * (site ? 0.95 : 1.4)
      const p = v(X, height(X, S) - 0.016, -S)
      if (i % 3) {
        // Shed needles lying flat on the crust.
        const px = X + 0.17 * cos(a),
          ps = S + 0.17 * sin(a)
        tri(
          p,
          p.clone().add(v(0.011, 0.026, 0.009)),
          v(px, height(px, ps) + 0.017, -ps),
          k % 2 ? 0x675133 : 0x43472c,
        )
      } else if (k < 3) tuft(X, S, k ? 0.24 : 0.44, k ? 11 : 20)
    }
    if (i % 4 === 0) {
      const first = geo.positions.length
      const radius = 0.105 + rnd() * 0.193
      // A kicked pebble exposes its underside. Close both poles and
      // reuse the same seven rim samples so later props stay in place.
      const y = height(x, s)
      const top = v(x, y + radius * 0.67, -s)
      const bottom = v(x, y - radius * 0.2, -s)
      const rim = []
      for (let j = 0; j < 7; j++) {
        const t = (j * PI * 2) / 7
        const r = radius * (0.88 + 0.12 * cos(3 * t + s))
        rim.push(v(x + r * cos(t), y + radius * (0.25 + 0.21 * rnd()), -s + r * 0.72 * sin(t)))
      }
      // Use the old duplicate seam sample to offset the snow crown.
      top.x += (rnd() - 0.5) * 0.56 * radius
      bottom.z += 0.14 * radius
      for (let j = 0; j < 7; j++) {
        const a = rim[j]
        const b = rim[(j + 1) % 7]
        const c = a.clone().lerp(bottom, 0.23)
        const d = b.clone().lerp(bottom, 0.23)
        c.y = d.y = y + radius * 0.04
        tri(top, b, a, j % 3 ? 0xdbe6ef : 0xb0bdc5)
        tri(a, b, c, 0x64646a)
        tri(c, b, d, 0x545660)
        tri(bottom, c, d, j % 2 ? 0x464342 : 0x53504d)
      }
      movable(x, s, first, radius, radius * 0.35, true)
    }
  }
  const tiles = []
  for (const [i, { positions, tints }] of groups) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(tints, 3))
    groups.get(i).attributes = g.attributes
    g.computeVertexNormals()
    const m = new T.Mesh(g, mat)
    m.receiveShadow = true
    scene.add(m)
    tiles.push([i * 16 + 8, m])
  }
  return (s, tier, rider, clock) => {
    if (rider) loose.update(clock, [rider])
    for (const [where, m] of tiles) {
      m.visible = tier > 0 && where - s >= -13 && where - s < (tier === 2 ? 48 : 30)
      m.castShadow = m.visible && Math.abs(where - s) < 21
    }
  }
}