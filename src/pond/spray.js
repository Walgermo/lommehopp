import * as T from 'three/webgpu'
import { snowfall } from '../gi/snowfall.js'
import { POND_WIND } from '../cloth.js'
import { edgeLoad, pondPoseAt } from './wake.js'
import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  texture,
  attribute,
  varying,
  modelViewMatrix,
  mix,
  max,
  smoothstep,
  exp,
  clamp,
  select,
  Discard,
  positionLocal,
} from 'three/tsl'
import { billboardGeometry, billboardVertex, particleCenter } from '../gpu/billboards.js'
import { sprayFootprint, spraySection, waterBead } from '../gpu/water-contact.js'
import { valueNoise, valueNoiseD } from '../gpu/noise.js'
import { pondWaveGrid } from '../gpu/wave-field.js'
import { DT, HZ, ENTRY, EXIT, HALF_WIDTH, FINISH, height, slope } from './physics.js'
import { transparentFocus } from '../gpu/transparent-focus.js'

const { sin: msin, cos: mcos, min: mmin, max: mmax, PI } = Math
const span = 44 // Samples from each edge retained in the unbroken sheet.

// The pond locks its lighting for the run. Bake linear colours once so mist
// and individual beads share the bank's light without per-fragment light loops.
export function sprayPalette(hemi, sun) {
  const sky = (hemi?.color.clone() ?? new T.Color(0xa7caff)).multiplyScalar(0.45 * (hemi?.intensity ?? 1.94))
  const key = (sun?.color.clone() ?? new T.Color(0xffe4c6)).multiplyScalar(0.13 * (sun?.intensity ?? 4.05))
  // Multiple scattering in the mist softens saturated blue-hour shadows.
  const mist = sky.clone().lerp(new T.Color().setScalar(sky.b), 0.16).add(key.clone().multiplyScalar(0.59))
  const rim = mist.clone().multiplyScalar(1.42).add(key.clone().multiplyScalar(0.34))
  const glint = key.multiplyScalar(1.85).add(sky)
  const pool = mist.clone().multiply(new T.Color(0.055, 0.36, 0.42))
  return { mist, rim, glint, pool }
}

// Spray vertices are already in world space. Match the displaced surface's
// half-texel inset, downhill sign and packed height on both wave backends.
function waterClearance(field, tier) {
  const { dx, ds, cols, rows, entry } = pondWaveGrid(tier)
  const wave = texture(field.map)
  return (p) => {
    const st = p.xz.mul(vec2(dx / cols, -ds / rows)).add(vec2(0.5, (0.5 - entry * ds) / rows))
    const level = wave.sample(st).level(0).r.mul(255).sub(128).div(320)
    const wet = p.z.lessThan(-ENTRY).and(p.z.greaterThan(-EXIT)).and(p.x.abs().lessThan(HALF_WIDTH))
    return select(wet, p.y.sub(level), float(1))
  }
}

// One billboard per bead. Three r187 skips sizeNode on Points primitives on
// both backends, so position, footprint and opacity share one vertex path.
function particles(root, count, light, clearance) {
  const capacity = count * HZ
  const buffer = (size) =>
    new T.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(T.DynamicDrawUsage)
  const pos = buffer(3),
    speed = buffer(3),
    birth = buffer(4)
  const streams = [pos, speed, birth]
  const geo = billboardGeometry({ particleCenter: pos, speed, birth })
  geo.instanceCount = 0
  const clock = uniform(0)
  const speedAttr = attribute('speed', 'vec3')
  const birthAttr = attribute('birth', 'vec4')
  const streakV = varying(vec2(), 'sprayStreak')
  const lightV = varying(vec3(), 'sprayLight')

  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.fog = false
  // Droplets and the spray sheet stay crisp over the defocused lake (after depth of field).
  transparentFocus(mat)
  mat.vertexNode = Fn(() => {
    const age = clock.sub(birthAttr.x)
    const t = age.div(max(0.01, birthAttr.y))
    const fog = birthAttr.w.greaterThan(1.5)
    const drag = select(fog, float(4), float(1.45))
    const travel = float(1).sub(exp(drag.mul(age).negate())).div(drag)
    const p = particleCenter.add(speedAttr.mul(travel)).toVar()
    const g = select(fog, float(4), select(birthAttr.w.greaterThan(0.5), float(12), float(30)))
    p.y.subAssign(g.mul(age.sub(travel)).div(drag))
    const v = modelViewMatrix.mul(vec4(p, 1))
    const depth = max(0.01, v.z.negate())
    let opacity = float(1).sub(smoothstep(0.38, 1, t)).mul(smoothstep(0.75, 1.8, depth))
    const d = birthAttr.z.mul(select(fog, float(1).add(t.mul(2.7)), float(1)))
    if (clearance) {
      // Fraction of a spherical drop above the local waterline.
      const radius = max(0.001, d.mul(0.5))
      opacity = opacity.mul(smoothstep(radius.negate(), radius, clearance(p)))
    }
    const dead = t.lessThan(0).or(t.greaterThanEqual(1)).or(opacity.lessThan(0.001))
    const vel = speedAttr.mul(float(1).sub(drag.mul(travel))).toVar()
    vel.y.subAssign(g.mul(travel))
    const cam = modelViewMatrix.mul(vec4(vel, 0)).xyz
    const exposure = select(birthAttr.w.lessThan(0.5), float(0.0015), float(0))
    const pixels = sprayFootprint(v, depth, cam, exposure, d, 0.018, streakV)
    // Negative kinds are water in the thin interior of the crash fan.
    const density = select(birthAttr.w.lessThan(0), float(0.42), float(1))
    lightV.assign(vec3(birthAttr.w, opacity.mul(density), smoothstep(0.013, 0.048, d)))
    // Wide chase projects most beads below one pixel. Keep a soft core
    // and a hint of reflected water even against the bright sun path.
    const diameter = clamp(pixels, 2.25, 128)
    return select(dead, vec4(2, 2, 2, 1), billboardVertex(p, diameter))
  })()

  mat.fragmentNode = Fn(() => {
    // Closest point on a short projected velocity segment. Mist keeps its
    // soft round footprint, while fast droplets stretch along their path.
    const section = spraySection(streakV)
    const r = section.r2
    If(r.greaterThan(1), () => {
      Discard()
    })
    const tint = light.mist.toVar()
    const alpha = float(1).sub(smoothstep(0.22, 1, r)).toVar()
    If(lightV.x.greaterThan(1.5), () => {
      const falloff = float(1).sub(r)
      alpha.assign(falloff.mul(falloff).mul(0.17))
    }).ElseIf(lightV.x.lessThan(0.5), () => {
      const bead = waterBead(section, light, lightV.z)
      tint.assign(bead.rgb)
      alpha.mulAssign(bead.a)
    })
    return vec4(tint, alpha.mul(lightV.y))
  })()

  const cloud = new T.Mesh(geo, mat)
  cloud.name = 'pondDroplets'
  cloud.frustumCulled = false
  cloud.renderOrder = 5
  root.add(cloud)
  let total = 0,
    uploaded = 0,
    expires = 0
  function drop(x, y, z, vx, vy, vz, time, life, width, kind) {
    const i = total++ % capacity
    pos.setXYZ(i, x, y, z)
    speed.setXYZ(i, vx, vy, vz)
    birth.setXYZW(i, time, life, width, kind)
    expires = mmax(expires, time + life)
  }
  function draw(t) {
    clock.value = t
    cloud.visible = t < expires
    if (total === uploaded) return
    geo.instanceCount = mmin(total, capacity)
    const start = uploaded % capacity,
      n = total - uploaded
    const first = mmin(n, capacity - start)
    for (const a of streams) {
      if (n >= capacity) a.addUpdateRange(0, capacity * a.itemSize)
      else {
        a.addUpdateRange(start * a.itemSize, first * a.itemSize)
        if (n > first) a.addUpdateRange(0, (n - first) * a.itemSize)
      }
      a.needsUpdate = true
    }
    uploaded = total
  }
  function reset() {
    total = uploaded = expires = geo.instanceCount = 0
    cloud.visible = false
  }
  return { drop, draw, reset }
}

// Anchor the scallops to the position where the sheet left the ski.
// Each crest sheds a short string of beads just above its ballistic path.
function edgeLip(s, side) {
  return 1 + 0.13 * msin(3.83 * s + side) + 0.075 * mcos(8.1 * s - side)
}

function sheet(root, low, light, clearance) {
  const rows = low ? 5 : 9
  const geo = new T.PlaneGeometry(1, 1, 2 * span, rows)
  const pos = geo.attributes.position.setUsage(T.DynamicDrawUsage)
  const film = new T.BufferAttribute(new Float32Array(pos.count * 3), 3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('film', film)

  const filmAttr = attribute('film', 'vec3')
  const waterV = varying(vec3(), 'sheetWater')
  const distance = clearance && varying(float(), 'sheetClearance')

  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.side = T.DoubleSide
  mat.forceSinglePass = true
  transparentFocus(mat)

  mat.positionNode = Fn(() => {
    waterV.assign(filmAttr)
    if (clearance) distance.assign(clearance(positionLocal))
    return positionLocal
  })()

  mat.fragmentNode = Fn(() => {
    const water = waterV
    const p = water.xy.mul(vec2(15, 23)).toVar()
    const fold = valueNoise(p.mul(vec2(0.28, 0.09))).toVar()
    p.addAssign(fold.mul(0.84))
    const d = valueNoiseD(p)
    const ripple = valueNoise(p.mul(vec2(2.4, 4.7)).add(d.x.mul(1.4)))
    const fine = valueNoise(p.mul(vec2(5.2, 8.1)).add(ripple))
    const lace = d.x.mul(0.49).add(ripple.mul(0.35)).add(fine.mul(0.16))
    // Water breaks into fingers before the sheet tears. Carry their
    // centres from the release point so the rim doesn't crawl in replay.
    const finger = smoothstep(0.49, 0.84, fold)
    const crest = smoothstep(0.66, 0.98, water.y).mul(finger)
    const holes = smoothstep(0.16, 0.51, lace.sub(water.y.mul(water.y).mul(0.33)))
    const glint = smoothstep(0.4, 0.76, ripple.mul(0.58).add(fine.mul(0.42)).add(d.y.mul(0.28)).sub(d.z.mul(0.22)))
    const foam = smoothstep(0.36, 0.83, lace.add(crest.mul(0.32)))
    const c = mix(light.pool, light.mist, glint).toVar()
    c.assign(mix(c, light.rim, foam.mul(0.69)))
    c.addAssign(light.glint.mul(float(0.46).mul(smoothstep(0.73, 0.9, lace)).add(crest)))
    // Harden alpha so a failed Discard / sparse lace cannot leave a grey pool-wide facet.
    If(water.z.lessThan(0.02), () => {
      Discard()
    })
    const torn = max(holes, crest.mul(smoothstep(0.21, 0.56, lace)))
    let a = water.z.mul(torn).mul(float(0.46).add(glint.mul(0.54)))
    // Interpolate distance across the falling sheet, then soften contact
    // over 3.2 mm so the tip of each triangle can rejoin the wake.
    if (distance) a = a.mul(smoothstep(-0.02, 0.02, distance))
    If(a.lessThan(0.02), () => {
      Discard()
    })
    return vec4(c, a)
  })()

  const mesh = new T.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  root.add(mesh)
  function draw(r, history) {
    // Crash sheet was leaving large pale triangle facets over the splash (Mac #31
    // recheck). Wake sheet only — particles/confetti own the tip-under FX.
    if (r.crashAt) {
      mesh.visible = false
      return
    }
    mesh.visible = !!r.entryAt && (!r.exitAt || r.tick - r.exitAt < span)
    if (!mesh.visible) return
    for (let i = -span; i <= span; i++) {
      const age = Math.abs(i)
      const t = age * DT
      const sign = i < 0 ? -1 : 1
      const h = history[(r.tick - age + history.length) % history.length]
      const travel = (1 - Math.exp(-1.45 * t)) / 1.45
      const strength = sign < 0 ? h.left : h.right
      const lip = edgeLip(h.s, sign)
      for (let j = 0; j <= rows; j++) {
        const f = j / rows
        const k = span + i + j * (2 * span + 1)
        const lateral = 0.16 + strength * travel * (5.7 + 1.3 * msin(PI * f) - 0.8 * f)
        const behind = 0.05 + t * h.v * 0.08 + (1 - f) * 0.18
        const lift = 5.5 * strength * f * travel * (1 + (lip - 1) * f * f) - (30 * (t - travel)) / 1.45
        pos.setXYZ(
          k,
          h.x + sign * lateral * h.c - behind * h.d + h.vx * travel * 0.21,
          -0.04 + lift,
          -h.s + sign * lateral * h.d + behind * h.c - h.v * travel * 0.21,
        )
        const sinceEntry = (r.tick - age - r.entryAt) * DT
        const fade = h.wet ? mmin(1, sinceEntry * 26, age * 0.6, (1 - age / span) * 2.1) * 1.15 : 0
        film.setXYZ(k, sign * h.s, f, mmin(1, fade))
      }
    }
    pos.needsUpdate = film.needsUpdate = true
  }
  return draw
}

function confetti(root, low) {
  const n = low ? 90 : 210
  const paper = new T.InstancedMesh(new T.PlaneGeometry(), new T.MeshBasicNodeMaterial({ side: T.DoubleSide }), n)
  const colors = [0xffba17, 0xef321b, 0xfff0ce, 0x156cc0, 0x07d9c7].map((c) => new T.Color(c))
  for (let i = 0; i < n; i++) paper.setColorAt(i, colors[i % colors.length])
  paper.frustumCulled = false
  paper.instanceMatrix.setUsage(T.DynamicDrawUsage)
  root.add(paper)
  const dummy = new T.Object3D()
  return (t) => {
    paper.visible = t >= 0 && t < 3.3
    if (!paper.visible) return
    for (let i = 0; i < n; i++) {
      const u = (i * 0.61803) % 1,
        v = (i * 0.35355) % 1
      const age = mmax(0, t - 0.24 * v)
      const a = age * (6 + 7 * u) + i
      const reach = 1 - Math.exp(-2.5 * age)
      const y = (5.8 + 2.45 * msin(i)) * reach - 2.9 * age + 0.24 * msin(a)
      const scale = mmin(1, age * 20, mmax(0, y) * 4)
      dummy.position.set(
        (i % 2 ? 1 : -1) * (8.2 - reach * (3 + 9 * u)) + 0.27 * msin(a),
        height(FINISH) + y,
        -FINISH + reach * (5 * v - 2) + 0.23 * mcos(a),
      )
      dummy.scale.set(0.085 * scale, 0.19 * scale, 1)
      dummy.rotation.set(a, 1.34 * a, 2 * i + 0.62 * a)
      dummy.updateMatrix()
      paper.setMatrixAt(i, dummy.matrix)
    }
    paper.instanceMatrix.needsUpdate = true
  }
}

export function createSpray(scene, { mobile, tier, reduced, hemi, sun, snow, field }) {
  // The water pass excludes this entire layer from the planar mirror and
  // opaque captures. Keep snowfall visible even when spray resets to idle.
  const overlay = new T.Group()
  overlay.name = 'pondSpray'
  scene.add(overlay)
  const flakes = snowfall(overlay, { mobile, tier, reduced, wind: POND_WIND, snow, floor: 0 })
  const root = flakes ? new T.Group() : overlay
  if (flakes) overlay.add(root)
  const low = mobile || tier === 0
  const count = low ? 20 : tier === 2 ? 56 : 42
  const palette = sprayPalette(hemi, sun)
  const light = Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, vec3(...color.toArray())]))
  const clearance = field && waterClearance(field, tier)
  const cloud = particles(root, count, light, clearance)
  const drawSheet = sheet(root, low, light, clearance)
  const celebrate = confetti(root, low)
  const history = Array.from({ length: span + 1 }, () => ({}))
  let seed
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function emit(r, h, tick) {
    seed = Math.imul(tick, 331799)
    const time = tick * DT
    const crash = tick - r.crashAt
    const quiet = reduced?.matches
    const budget = quiet ? Math.floor(count * 0.56) : count
    if (r.crashAt && crash >= 0) {
      if (crash >= 0.28 * HZ) return
      // Hold the strike heading through the tumble. The 0.28s emission
      // fits in the sheet's existing history, including skipped draws.
      const hit = history[r.crashAt % history.length]
      const bank = T.MathUtils.clamp(hit.roll * 2.8, -1, 1)
      const force = (0.64 + 0.36 * mmin(1, Math.hypot(hit.v, hit.vx) / 20)) * (1 - crash * DT * 2.25)
      for (let j = 0; j < budget * 2; j++) {
        // Two ballistic lobes open out from the edges and leave a window
        // over the rider. The loaded ski throws the higher, brighter rim.
        const side = rand() < 0.5 - bank * 0.19 ? 1 : -1
        const mist = j % 14 === 0
        const rim = !mist && j % 4 === 0
        // A few coherent jets alternate with the loose interior beads.
        // Give each jet a stable direction across successive release ticks.
        const jet = !mist && !quiet && j % 4 < 2
        const angle = jet ? 0.47 + 0.22 * ((j >> 2) % 4) + 0.065 * rand() : 0.34 + 0.97 * rand()
        const speed = force * (1 - side * 0.24 * bank) * (rim ? 16 + rand() : 6 + 9 * rand())
        const spread = side * speed * mcos(angle)
        const lift = speed * msin(angle) * (mist ? (quiet ? 0.68 : 0.84) : 1)
        const along = hit.v * (jet ? 0.23 + 0.12 * rand() : 0.09 + 0.44 * rand())
        const offset = side * (0.23 + 0.19 * rand())
        const life = mist ? 0.32 + 0.18 * rand() : 0.65 + 0.34 * rand()
        let width
        if (mist) width = quiet ? 0.19 + rand() * 0.34 : 0.25 + rand() * 0.36
        else if (jet) width = 0.045 + 0.075 * rand() ** 2
        else width = rim ? 0.037 + 0.062 * rand() ** 3 : 0.012 + 0.046 * rand() ** 4
        cloud.drop(
          h.x + offset * hit.c,
          0.03,
          -h.s + offset * hit.d,
          spread * hit.c + along * hit.d,
          lift,
          spread * hit.d - along * hit.c,
          time,
          life,
          width,
          mist ? 2 : rim ? 0 : -1,
        )
      }
      return
    }
    const snow = !h.wet
    const n = snow ? Math.ceil(0.19 * budget) : budget
    // A successful skim leaves water on the tail. Spend part of the
    // existing snow budget on beads for the first quarter second ashore.
    const exitAge = (tick - r.exitAt) * DT
    const beads = r.exitAt && exitAge >= 0 && exitAge < 0.25 ? Math.round(n * 0.72 * (1 - 4 * exitAge)) : 0
    const floor = height(h.s),
      grade = slope(h.s)
    for (let j = 0; j < n; j++) {
      // On mobile there are only four snow samples. Alternate the first
      // one so the sole mist particle does not always leave the left edge.
      const side = (j + (snow || beads ? tick : 0)) % 2 ? 1 : -1
      const force = side === 1 ? h.right : h.left
      if (j < beads) {
        const behind = 0.84 + 0.16 * rand()
        const spread = side * force * (1.9 + 3.4 * rand())
        const speed = h.v * (0.39 + 0.29 * rand())
        cloud.drop(
          h.x + 0.14 * side * h.c - behind * h.d,
          height(h.s - behind * h.c) + 0.038,
          -h.s + 0.14 * side * h.d + behind * h.c,
          spread * h.c + speed * h.d,
          force * (2.4 + 3.9 * rand()) + speed * grade,
          spread * h.d - speed * h.c,
          time - rand() * DT,
          0.24 + rand() * 0.13,
          0.024 + 0.033 * rand() ** 2,
          0,
        )
        continue
      }
      if (!snow && (j === 2 || j === 3)) {
        const lateral = 0.16 * side
        const spread = side * force * (4.78 + 0.63 * rand())
        const lift = force * (5.5 * edgeLip(h.s, side) + 0.1 + 0.65 * rand())
        cloud.drop(
          h.x + lateral * h.c - 0.05 * h.d,
          0.01,
          -h.s + lateral * h.d + 0.05 * h.c,
          spread * h.c + h.vx * 0.13,
          lift,
          spread * h.d - h.v * 0.13,
          time,
          0.44 + rand() * 0.16,
          quiet ? 0.017 + 0.022 * rand() : 0.026 + 0.033 * rand(),
          0,
        )
        continue
      }
      const mist = j % (snow ? 7 : 9) === 0
      const behind = snow ? 0.48 + 0.57 * rand() : rand() * 0.86 - 0.16
      const spread = side * force * (snow ? 0.72 + 1.5 * rand() : 2.4 + 5.9 * rand())
      const speed = h.v * (0.02 + rand() * 0.4)
      const launch = force * (snow ? 0.8 + rand() * 2.5 : 1.2 + 6.1 * rand())
      const size = mist ? (snow || quiet ? 0.12 : 0.19) + 0.2 * rand() : 0.008 + 0.045 * rand() ** 5
      cloud.drop(
        h.x + 0.16 * side * h.c - behind * h.d,
        floor - behind * grade + 0.025,
        -h.s + 0.16 * side * h.d + behind * h.c,
        spread * h.c + speed * h.d,
        (mist ? 0.63 : 1) * launch + speed * grade,
        spread * h.d - speed * h.c,
        time - rand() * DT,
        mist ? 0.42 : 0.45 + rand() * 0.31,
        size,
        mist ? 2 : snow ? 1 : 0,
      )
    }
  }

  let last, done, win
  function reset() {
    last = done = win = 0
    cloud.reset()
    root.visible = false
    for (const h of history)
      Object.assign(h, { s: 0, x: 0, v: 10, vx: 0, c: 1, d: 0, left: 0, right: 0, wet: false, roll: 0 })
  }
  reset()
  function update(r, time) {
    flakes?.update(time)
    if (r.tick < last) reset()
    if (!r.tick) return
    root.visible = true
    if (r.done && !done) done = time
    const now = r.tick * DT + (done ? mmax(0, time - done) : 0)
    if (!win && r.success && r.s > FINISH - 8) win = now - (r.s - FINISH + 8) / r.v
    celebrate(win && !reduced?.matches ? now - win : -1)

    for (let tick = mmax(last + 1, r.tick - HZ + 1); tick <= r.tick; tick++) {
      const prev = history[(tick - 1) % history.length]
      const h = history[tick % history.length]
      const pose = pondPoseAt(r, tick)
      const f = 1 / (r.tick - tick + 1)
      h.s = pose?.s ?? prev.s + (r.s - prev.s) * f
      h.x = pose?.x ?? prev.x + (r.x - prev.x) * f
      h.v = pose?.v ?? prev.v + (r.v - prev.v) * f
      h.vx = pose?.vx ?? prev.vx + (r.vx - prev.vx) * f
      h.roll = pose?.roll ?? prev.roll + (r.roll - prev.roll) * f
      const yaw = Math.atan2(h.vx, h.v)
      h.c = mcos(yaw)
      h.d = msin(yaw)
      h.wet = !!r.entryAt && tick >= r.entryAt && (!r.exitAt || tick < r.exitAt)
      const entry = h.wet ? 0.6 * Math.exp(-13 * (tick - r.entryAt) * DT) : 0
      const base =
        (0.37 + 0.035 * h.v + entry + 0.35 * (pose ?? r).danger) *
        (0.98 + 0.058 * msin(h.s * 1.78) + 0.024 * mcos(h.s * 3.3))
      h.left = base * edgeLoad(h.roll, -1)
      h.right = base * edgeLoad(h.roll, 1)
      emit(r, h, tick)
    }
    if (last !== r.tick) drawSheet(r, history)
    last = r.tick
    cloud.draw(now)
  }
  function dispose() {
    flakes?.dispose()
    scene.remove(overlay)
    for (const item of root.children) {
      item.geometry.dispose()
      item.material.dispose()
      if (item.isInstancedMesh) item.dispose()
    }
  }
  return { update, reset, dispose }
}
