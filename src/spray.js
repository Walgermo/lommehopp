import { slideAt } from './finish.js'
import { granules } from './granules.js'
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  attribute,
  varying,
  cameraProjectionMatrix,
  mat3,
  modelViewMatrix,
  cameraPosition,
  mix,
  max as tslMax,
  min as tslMin,
  abs as tslAbs,
  sin as tslSin,
  cos as tslCos,
  exp,
  pow,
  length,
  normalize,
  smoothstep,
  clamp as tslClamp,
  select,
  step,
  sign,
  fract,
  mod,
  dot,
} from 'three/tsl'
import { rng } from './alpine.js'
import { makeDynamicGi } from './gpu/dynamic-gi.js'
import { clamp, HZ } from './physics.js'
import { billboardGeometry, billboardVertex, particleCenter, particleUV } from './gpu/billboards.js'
const { sin, cos, min, max, abs } = Math

// Analytical trajectories in a ring of contact events. Scrubbing to a frame
// reconstructs only the living part of the spray, seeded by simulation tick.
export function powderFX(scene, terrain, mobile, night, lamp, weather, quality, caps) {
  const crumbs = granules(scene, terrain, quality)
  // LOM-16: temporal analytic bounce (shader-skills dual-HG + snowlight patches).
  const light = makeDynamicGi(lamp, terrain)
  const capacity = mobile ? 1900 : 3900
  const stream = (size) =>
    new T.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(T.DynamicDrawUsage)
  const pos = stream(3),
    vel = stream(3),
    data = stream(4),
    plane = stream(3)
  const geo = billboardGeometry({ particleCenter: pos, launch: vel, birth: data, plane })
  geo.instanceCount = 0
  const clock = uniform(0),
    pixel = uniform(720)
  const launchAttr = attribute('launch', 'vec3')
  const birthAttr = attribute('birth', 'vec4')
  const planeAttr = attribute('plane', 'vec3')
  const moteV = varying(vec4(), 'sprayMote')
  const worldV = varying(vec3(), 'sprayWorld')

  const material = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  material.vertexNode = Fn(() => {
    const age = clock.sub(birthAttr.x)
    const t = age.div(tslMax(0.01, birthAttr.y))
    const dust = step(0.14, birthAttr.w)
    const resistance = mix(float(0.87), float(4.35), dust)
    const reach = float(1).sub(exp(age.negate().mul(resistance))).div(resistance)
    const offset = launchAttr.mul(reach).toVar()
    offset.y.subAssign(float(9.81).mul(age.sub(reach)).div(resistance))
    const swirl = age.mul(float(0.9).add(birthAttr.z.mul(0.6)))
    offset.xz.addAssign(
      dust
        .mul(age)
        .mul(
          vec2(
            float(0.56).add(float(0.52).mul(tslSin(swirl.mul(7).add(birthAttr.z.mul(32))))),
            float(0.3).mul(tslCos(birthAttr.z.mul(31).add(swirl.mul(8)))),
          ),
        ),
    )
    const side = sign(launchAttr.x)
    const angle = age.mul(float(6.3).add(birthAttr.z.mul(3))).add(1.2)
    const radius = dust.mul(tslMin(0.27, age.mul(0.58))).mul(exp(age.mul(-0.66)))
    offset.xy.addAssign(radius.mul(vec2(side.mul(float(1).add(tslCos(angle))), float(0.65).add(tslSin(angle)))))
    const p = particleCenter.add(offset)
    const heightAbovePlane = dot(offset, planeAttr)
    const mv = modelViewMatrix.mul(vec4(p, 1))
    const dist = tslMax(0.1, mv.z.negate())
    const alpha = float(1)
      .sub(smoothstep(0.23, 1, t))
      .mul(smoothstep(0.8, 2, dist))
      .mul(smoothstep(-0.14, 0.015, heightAbovePlane.add(0.035)))
    const dead = t.greaterThanEqual(1).or(age.lessThan(0)).or(birthAttr.w.equal(0)).or(alpha.lessThan(0.001))
    moteV.assign(vec4(birthAttr.z, select(dead, float(0), alpha), t, dust))
    worldV.assign(p)
    const diameter = birthAttr.w.mul(float(1).add(dust.mul(2.4).mul(t)))
    const size = tslClamp(diameter.mul(pixel).mul(0.5).mul(cameraProjectionMatrix[1].y).div(dist), 1, 190)
    return select(dead, vec4(2, 2, 2, 1), billboardVertex(p, size))
  })()
  const q = particleUV().mul(2).sub(1)
  const seed = moteV.x.mul(53)
  const puff = q.mul(4).add(vec2(seed, seed.mul(0.76))).add(moteV.z.mul(2))
  const billow = tslSin(puff.x.add(tslSin(puff.y).mul(1.4))).mul(tslCos(puff.y.add(tslSin(puff.x.mul(2)).mul(0.65))))
  material.colorNode = Fn(() => {
    const lightAmt = float(0.5).add(float(0.5).mul(tslSin(moteV.x.mul(53).add(moteV.z.mul(4)))))
    // Self-shadowed core: denser grains stay cooler/blue; lit rims go warm white.
    const core = float(0.35).add(float(0.65).mul(lightAmt))
    const c = mix(vec3(0.42, 0.58, 0.78), vec3(1, 0.99, 0.94), float(0.18).add(float(0.82).mul(core))).toVar()
    If(moteV.w.greaterThan(0.5), () => {
      c.assign(mix(vec3(0.4, 0.58, 0.8), vec3(1, 1, 0.985), float(0.49).sub(q.y.mul(0.53)).add(billow.mul(0.22))))
    })
    // Daytime sun catch — volumetric-feeling sparkle toward camera/light.
    If(night.lessThan(0.5), () => {
      const eyeRay = normalize(worldV.sub(cameraPosition))
      const sunGlint = pow(tslMax(0, tslSin(moteV.x.mul(71).add(moteV.z.mul(5.2)).add(dot(eyeRay, vec3(3, 7, 2))))), 8)
      c.addAssign(vec3(1, 0.96, 0.88).mul(sunGlint).mul(0.55).mul(float(1).sub(weather.x.mul(0.4))))
      c.mulAssign(float(0.88).add(float(0.18).mul(core)))
    })
    c.mulAssign(mix(vec3(1), vec3(0.65, 0.65, 0.92), tslMax(0, weather.y.negate())))
    c.mulAssign(mix(vec3(1), vec3(1.06, 0.87, 0.81), tslMax(0, weather.y)))
    c.mulAssign(float(1).sub(weather.x.mul(0.11)))
    // Night: dual-HG scatter + 5-patch snow bounce (shader-skills volume.glsl lineage).
    If(night.greaterThan(0.5), () => {
      const eyeRay = normalize(worldV.sub(cameraPosition))
      c.assign(c.mul(light.particleRadiance(worldV, eyeRay)))
    })
    return c
  })()
  material.opacityNode = Fn(() => {
    // Turbulent puffs spread and fade, while larger chips rotate in flight.
    const opacity = float(0).toVar()
    If(moteV.w.greaterThan(0.5), () => {
      const d = dot(q, q).add(billow.mul(0.13))
      opacity.assign(float(1).sub(smoothstep(0, 1, d)).mul(float(0.94).add(billow.mul(0.22))).mul(0.211))
    }).Else(() => {
      const spin = seed.add(moteV.z.mul(12))
      const local = q.mul(tslCos(spin)).add(vec2(q.y.negate(), q.x).mul(tslSin(spin)))
      const rim = tslMax(tslAbs(local.x).mul(1.22), tslAbs(local.y).add(tslAbs(local.x).mul(0.43)))
      opacity.assign(float(0.94).mul(float(1).sub(smoothstep(0.62, 1, rim))))
    })
    return moteV.y.mul(opacity)
  })()
  const cloud = new T.Mesh(geo, material)
  cloud.onBeforeRender = light.bind
  cloud.frustumCulled = false
  cloud.renderOrder = 3
  scene.add(cloud)
  let next = 0,
    last = 0,
    written = 0,
    postStep = 0
  function emit(x, y, z, vx, vy, vz, t, life, d, seed, n) {
    crumbs.emit(x, y, z, vx, vy, vz, t, d, seed, n)
    pos.setXYZ(next, x, y, z)
    vel.setXYZ(next, vx, vy, vz)
    data.setXYZW(next, t, life, seed, d)
    plane.setXYZ(next, n[0], n[1], n[2])
    next = (next + 1) % capacity
    if (geo.instanceCount < capacity) geo.instanceCount++
    written++
  }
  function contact(f, id, time, landing = 0, crash = false) {
    if (f.air > 0.004 && !crash) return
    const rand = rng(Math.imul(id + 34, 81221) >>> 0)
    if (crash && f.air > 0.004) return
    const hit = crash ? 0.48 : landing
    const skid = f.skid || 0
    const speed = clamp(f.v / 19),
      slide = speed * (1 - 0.74 * f.hard)
    if (hit === 0 && slide < 0.05) return
    const power = min(2, 0.25 + speed * 0.58 + f.sink * 10 + hit * 0.91)
    const count = Math.ceil(
      (4 + slide * (12 + abs(f.lean) * 6 + 32 * skid) + hit * 203) * (mobile ? 0.56 : 1),
    )
    const ax = sin(f.yaw),
      az = cos(f.yaw)
    const [sx, ss] = terrain.slope(f.x, f.s)
    const n = [-sx, 1, ss]
    // The loaded edge throws a sheet of loose snow to the outside of
    // the turn. Fine powder rises above the heavier ballistic grains.
    const carve =
      terrain.alpine && !hit
        ? clamp((abs(f.lean) - 0.27) / 0.6) *
          clamp(f.load * 1.2) *
          speed *
          (1 - f.hard) *
          (0.38 + 0.62 * f.deep)
        : 0
    const split = f.throwL + f.throwR > 0 ? f.throwL / (f.throwL + f.throwR) : 0.5
    const ratio = split + ((f.lean > 0 ? 1 : 0) - split) * 0.68 * carve
    for (let j = 0; j < count; j++) {
      const side = rand() < ratio ? -1 : 1
      const vol = (side < 0 ? f.throwL : f.throwR) ?? f.sink * 0.45
      const energy = power * (0.44 + min(0.78, vol * 57)) * (1 - 0.32 * f.hard) + hit * 0.89
      const sheet = side * f.lean < 0 ? carve : 0
      const dust = rand() < 0.162 + skid * 0.105 + 0.14 * sheet
      const eject = side * (0.32 + rand() ** 2 * 3.38) * energy * (1 + skid * 0.28 + sheet * 0.72)
      let along = hit ? (rand() - 0.52) * 1.65 : -0.21 - rand() * 0.65
      if (f.bed) {
        const i = side < 0 ? 0 : 1
        const nose = f.bed[i],
          mid = f.bed[i + 2],
          heel = f.bed[i + 4]
        const w = rand() * (nose + mid + heel)
        along = ((w < nose ? 0.68 : w < nose + mid ? 0 : -0.68) + rand() * 0.43 - 0.215) * cos(f.pitch)
      }
      const cross = side * (0.154 + 0.047 * rand())
      const dx = ax * along + cross * az,
        ds = az * along - cross * ax
      const follow = crash ? 0.1 : rand() * 0.42 + (dust ? 0.1 : 0.28)
      const lift = (0.45 + rand() ** 2 * 3.31 + sheet * (dust ? 1.45 : 0.48)) * energy
      const slopeLift = clamp((sx * az - ss * ax) * eject, -1, 1.5) * sheet
      const dv = (rand() - 0.5) * hit * 5
      const size = dust ? 0.2 + rand() * 0.39 : 0.008 + rand() ** 3 * (0.029 + energy * 0.011)
      emit(
        f.x + dx,
        f.y + 0.04 + sx * dx + ss * ds,
        -f.s - ds,
        f.vx * follow + eject * az + dv * ax,
        f.vy * follow * (crash ? 0 : 1) + lift + slopeLift,
        -f.v * follow + eject * ax - dv * az,
        time,
        (dust ? 0.5 : 0.26) + rand() * 0.43 + hit * 0.29 + (dust ? 0.21 * sheet : 0),
        size * (dust ? 1 + 0.43 * sheet : 1),
        rand(),
        n,
      )
    }
  }
  // A tree strike shakes loose chunks above the impact, followed by finer drift.
  function unload(event) {
    const b = event.branch ?? terrain.shoots[event.id],
      rand = rng(7323 + event.tick + b.id)
    const count = Math.ceil((mobile ? 35 : 73) * (0.44 + event.force))
    for (let j = 0; j < count; j++) {
      const t = 0.22 + rand() * 0.78,
        dust = rand() < 0.12
      const x = b.x + b.side * (b.root + (b.length - b.root) * t)
      const y = b.y + (b.ty - b.y) * t
      emit(
        x,
        y + 0.09,
        -b.s + 0.27 * (rand() - 0.5),
        b.side * (rand() - 0.28) * 1.35,
        0.18 + rand() * 0.74,
        -event.force * (0.36 + rand() * 2.6),
        event.tick / HZ + 0.076 * (1 - t) + 0.059 * rand(),
        0.65 + rand() * 0.48,
        dust ? 0.18 + 0.16 * rand() : 0.013 + 0.072 * rand() ** 3,
        rand(),
        [0, 0, 0],
      )
    }
  }
  function branches(f, tree) {
    const rand = rng(f.tick),
      x = tree[0],
      s = tree[1],
      y = terrain.height(x, s)
    for (let j = 0; j < (mobile ? 170 : 340); j++) {
      const a = rand() * 6.283,
        d = 0.18 + rand() * 0.77,
        h = 1.62 + rand() * 2.4
      emit(
        x + d * cos(a),
        y + h,
        -s + d * sin(a),
        cos(a) * rand() * 2.4,
        0.2 - rand() * 1.6,
        sin(a) * rand() * 2.4,
        f.tick / HZ + rand() * 0.35,
        1.6,
        0.019 + 0.085 * rand() ** 3,
        rand(),
        [0, 0, 0],
      )
    }
  }
  // Emit where a joint or a loose edge actually displaces fresh snow.
  // Small scraping events add up, independently of the display frame rate.
  function rockBurst({ pos: origin, n, v, volume, force, hit }, t) {
    const count = min(mobile ? 92 : 165, Math.floor(volume * (mobile ? 2200 : 4100)))
    if (!count) return
    const rand = rng((Math.round(120 * t) * 7817) ^ Math.round(origin.z * 521 + origin.x * 71))
    const normal = [n.x, n.y, n.z]
    for (let i = 0; i < count; i++) {
      const a = rand() * 2 * Math.PI
      const spread = (0.3 + 2.3 * rand()) * (0.3 + force)
      const kick = (0.52 + rand() * 2.6) * (0.36 + force)
      const drag = rand() * 0.21
      const x = origin.x + cos(a) * 0.1,
        z = origin.z + sin(a) * 0.1
      const vx = v.x * drag + cos(a) * spread + n.x * kick
      const vz = v.z * drag + sin(a) * spread + n.z * kick
      const vy = v.y * drag + n.y * kick + 0.65 * spread
      const y = origin.y + rand() * 0.13
      const seed = rand()
      if (i % 7 === 0 && volume > 0.001) {
        crumbs.shed(x, y, z, vx, vy, vz, t, 0.045 + seed * 0.055, hit)
      } else {
        const d = rand() < 0.19 ? 0.17 + rand() * 0.22 : 0.012 + rand() * 0.021
        emit(x, y, z, vx, vy, vz, t, 0.35 + rand() * 0.48, d, seed, normal)
      }
    }
    flushImpact()
  }
  function flushImpact() {
    for (const attr of [pos, vel, data, plane]) {
      attr.clearUpdateRanges()
      attr.needsUpdate = true
    }
  }
  function bounce(p, volume, t) {
    const speed = p.v.length()
    if (speed < 0.17 && p.impact < 0.35) return
    const force = clamp(0.13 * p.impact + 0.053 * speed, 0, 1.45)
    p.grains = (p.grains || 0) + volume * (mobile ? 27000 : 51000) * (0.34 + force)
    const count = min(55, Math.floor(p.grains))
    if (!count) return
    p.grains -= Math.floor(p.grains)
    const rand = rng(Math.imul(1 + Math.round(t * 120), 12041) ^ Math.round(p.pos.x * 313 + p.pos.z * 17))
    const n = p.n,
      norm = [n.x, n.y, n.z]
    for (let j = 0; j < count; j++) {
      const angle = rand() * Math.PI * 2
      const speed = (0.24 + rand() * 2.7) * force,
        lift = (0.53 + rand() * 3.1) * force
      const dust = rand() < 0.18
      emit(
        p.pos.x - n.x * p.radius + cos(angle) * p.radius * 0.65,
        p.pos.y - n.y * p.radius + 0.03,
        p.pos.z - n.z * p.radius + sin(angle) * p.radius * 0.65,
        0.29 * p.v.x + cos(angle) * speed + n.x * lift,
        0.21 * p.v.y + n.y * lift,
        0.29 * p.v.z + sin(angle) * speed + n.z * lift,
        t,
        0.29 + 0.36 * rand() + force * 0.22,
        dust ? 0.16 + 0.21 * rand() : 0.012 + 0.05 * rand() ** 2,
        rand(),
        norm,
      )
    }
    flushImpact()
  }
  // Wrap a sparse, world-anchored field of windblown crystals around the eye.
  const windClock = uniform(0),
    seeded = rng(18223)
  function field(count) {
    return billboardGeometry({
      particleCenter: new T.InstancedBufferAttribute(Float32Array.from({ length: count * 3 }, () => seeded()), 3),
    })
  }
  const crystals = field(mobile ? 490 : 1180)
  const glowV = varying(float(), 'spindleGlow')
  const spindleMat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  spindleMat.vertexNode = Fn(() => {
    const span = vec3(32, 18, 44)
    const t = windClock
    const seed = particleCenter.z.mul(182)
    const travel = vec3(
      t.mul(float(0.63).add(float(0.26).mul(particleCenter.y))).add(float(0.27).mul(tslSin(seed.add(t.mul(1.4))))),
      float(-0.31).mul(t).add(float(0.15).mul(tslSin(seed.add(t.mul(1.65))))),
      t.mul(0.28),
    )
    const local = mod(particleCenter.mul(span).add(travel).sub(cameraPosition), span).sub(span.mul(0.5))
    const d = length(local)
    const sparkle = pow(tslMax(0, tslSin(seed.add(t.mul(2.7)).add(dot(normalize(local), vec3(7, 4, 6))))), 6)
    glowV.assign(
      float(0.28)
        .add(float(0.62).mul(sparkle))
        .mul(smoothstep(1.7, 4, d))
        .mul(float(1).sub(smoothstep(9, 19, d)))
        .mul(float(1).sub(smoothstep(6, 9, tslAbs(local.y)))),
    )
    const size = tslClamp(pixel.mul(float(0.013).add(float(0.024).mul(particleCenter.x))).div(tslMax(1, d)), 1, 5)
    return billboardVertex(cameraPosition.add(local), size)
  })()
  spindleMat.colorNode = Fn(() => vec3(1, 0.985, 0.948))()
  spindleMat.opacityNode = glowV.mul(float(1).sub(smoothstep(0.03, 1, dot(q, q))))
  const spindrift = new T.Mesh(crystals, spindleMat)
  spindrift.frustumCulled = false
  scene.add(spindrift)
  // Sample densely inside the small volume the miniature lamp can reach.
  const flakeCount = mobile ? 8500 : 15800
  const snowfall = field(flakeCount)
  const driftCentre = uniform(new T.Vector3()),
    observerVelocity = uniform(new T.Vector3()),
    shutter = uniform(0)
  const grainV = varying(vec4(), 'flurryGrain')
  const radianceV = varying(vec3(), 'flurryRad')
  const trailV = varying(vec4(), 'flurryTrail')
  const flurryMat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  flurryMat.vertexNode = Fn(() => {
    const seed = particleCenter.x.mul(73.5).add(particleCenter.z.mul(192))
    const size = fract(seed.mul(9.781))
    const t = windClock
    const a = seed.add(t.mul(float(2.1).add(particleCenter.y.mul(3.1))))
    const velocity = vec3(float(0.68).add(float(0.27).mul(particleCenter.z)), float(-1.18).sub(float(1.54).mul(size)), 0.34)
    const travel = velocity
      .mul(t)
      .add(vec3(float(0.117).mul(tslSin(a)), float(0.054).mul(tslSin(a.mul(1.43))), float(0.089).mul(tslCos(a))))
    const span = vec3(18, 13, 22)
    const cell = fract(particleCenter.add(travel.sub(driftCentre).div(span))).sub(0.5)
    const p = driftCentre.add(cell.mul(span))
    const eye = p.sub(cameraPosition)
    const d = tslMax(0.001, length(eye))
    const mv = modelViewMatrix.mul(vec4(p, 1))
    const rim = tslMax(tslAbs(cell.x), tslMax(tslAbs(cell.y), tslAbs(cell.z)))
    const fade = float(1).sub(smoothstep(0.395, 0.5, rim)).mul(smoothstep(0.8, 2.8, d))
    const dead = mv.z.greaterThan(-0.3).or(fade.lessThan(0.001))
    const facet = pow(tslAbs(tslSin(a.mul(1.64).add(dot(normalize(eye), vec3(6, 11, 5))))), 18)
    const brightness = float(0.019)
      .add(float(0.095).mul(facet))
      .mul(float(0.4).add(float(0.6).mul(size)))
      .add(weather.z.mul(float(0.48).add(float(0.29).mul(facet))))
    const base = mix(vec3(0.35, 0.53, 0.84), vec3(0.9, 0.95, 1), 0.4).add(vec3(0.2).mul(facet)).toVar()
    base.assign(mix(base, vec3(0.97, 1, 1), weather.z))
    // Night lamp: dual-HG scatter + temporal snow-patch bounce (LOM-16).
    If(night.greaterThan(0.5).and(weather.z.lessThan(0.5)), () => {
      base.assign(base.mul(light.particleRadiance(p, normalize(eye))))
    })
    radianceV.assign(base)
    // Project a moving flake with bounded blur and preserve its coverage
    // as the footprint grows (flurry.vert.glsl).
    const scale = pixel.mul(0.5).mul(cameraProjectionMatrix[1].y).div(tslMax(0.3, mv.z.negate()))
    const dia = float(0.009).add(size.mul(size).mul(0.044)).mul(scale)
    const defocus = tslMin(pixel.mul(0.012), pixel.mul(0.009).mul(tslAbs(d.reciprocal().sub(1 / 6))))
    const diameter = dia.mul(dia).add(defocus.mul(defocus)).add(1.1).sqrt()
    const cover = tslMin(1, dia.mul(dia).add(0.5).div(diameter.mul(diameter)))
    const relative = mat3(modelViewMatrix).mul(velocity.sub(observerVelocity))
    const motion = relative.xy.add(mv.xy.mul(relative.z).div(tslMax(0.3, mv.z.negate())))
      .mul(vec2(1, -1)).mul(scale).mul(shutter)
    const speed = length(motion)
    const len = tslMin(speed, tslMin(pixel.mul(0.014), diameter.mul(2)))
    const dir = motion.div(tslMax(0.001, speed))
    const extent = diameter.mul(2.55).add(len).ceil()
    const alpha = brightness.mul(fade).mul(cover).mul(diameter).div(diameter.add(len.mul(0.55)))
    trailV.assign(vec4(dir, len.mul(0.5), diameter.mul(0.5)))
    grainV.assign(vec4(alpha, night, extent, a))
    return select(dead.or(brightness.mul(fade).lessThan(0.014)), vec4(2, 2, 2, 1), billboardVertex(p, extent))
  })()
  flurryMat.colorNode = radianceV
  flurryMat.opacityNode = Fn(() => {
    const offset = particleUV().sub(0.5).mul(grainV.z)
    const along = tslClamp(dot(offset, trailV.xy), trailV.z.negate(), trailV.z)
    const p = offset.sub(trailV.xy.mul(along)).div(trailV.w)
    const d = dot(p, p)
    const edge = tslSin(p.x.mul(3).add(grainV.w)).mul(tslSin(p.y.mul(4).sub(grainV.w)))
    const core = float(1).sub(smoothstep(0.03, 1.12, d.mul(float(1).add(edge.mul(0.3)))))
    const halo = exp(d.mul(-0.82)).mul(grainV.y).mul(0.16)
    return tslMin(1, grainV.x.mul(core.add(halo)))
  })()
  const flurry = new T.Mesh(snowfall, flurryMat)
  flurry.frustumCulled = false
  flurry.onBeforeRender = light.bind
  flurry.renderOrder = 4
  scene.add(flurry)
  function aim(r, fixed, blur) {
    if (weather.value.z > 0) return
    light.aim()
    driftCentre.value.copy(lamp.position).addScaledVector(light.uniforms.axis.value, 2.45)
    observerVelocity.value.set(r.vx, r.vy, -r.v)
    if (fixed) observerVelocity.value.setScalar(0)
    shutter.value = blur ? (fixed ? 0.007 : 0.011) : 0
  }
  let windStart = 0
  function update(frames, r, extra, pixelHeight, hit, idle, orbit = 0) {
    flurry.visible = !!night.value || weather.value.z > 0
    snowfall.instanceCount = Math.floor(flakeCount * [0.48, 0.78, 1][quality.value])
    if (weather.value.z > 0) {
      driftCentre.value.set(r.x, r.y + 1, -r.s - 2)
      observerVelocity.value.set(r.vx, r.vy, -r.v)
      shutter.value = 0.006
    }
    spindrift.visible = !flurry.visible
    if (idle != null) windStart = idle
    windClock.value = night.value ? windStart + r.tick / HZ + extra : (idle ?? r.tick / HZ + extra)
    windClock.value += orbit
    pixel.value = pixelHeight
    clock.value = r.tick / HZ + extra + orbit
    if (r.tick < last || extra * HZ + 1 < postStep || (r.tick === 0 && last > 0)) {
      geo.instanceCount = 0
      last = next = postStep = 0
      crumbs.reset()
      caps.reset()
      data.array.fill(0)
      data.needsUpdate = true
    }
    cloud.visible = r.tick > 0
    const begin = next
    written = 0
    for (let i = max(last, r.tick - 210); i < r.tick; i++) {
      const f = frames[i]
      const crash = f.status === 'crash',
        land = frames[i - 1]?.air > 0 && f.air === 0 ? max(0.13, f.shock) : 0
      const tap = f.rockTap
      if (tap && tap.tick === f.tick) {
        const burst = caps.strike(
          tap.hit,
          new T.Vector3(tap.x, tap.y, tap.z),
          new T.Vector3(tap.nx, tap.ny, tap.nz),
          new T.Vector3(tap.vx, tap.vy, -tap.v),
          0.066,
          true,
        )
        if (burst) rockBurst(burst, f.tick / HZ)
      }
      contact(f, i, (i + 1) / HZ, land, crash)
      if (crash && hit?.[2] === 'pine') branches(f, hit)
      for (const event of f.brushes) if (event.tick === f.tick) unload(event)
    }
    if (r.status === 'finished' && !terrain.endless) {
      const f = frames[r.tick - 1]
      for (let k = postStep + 1; k <= Math.floor(extra * HZ); k++) {
        contact(slideAt(f, k / HZ, terrain), r.tick + k, (r.tick + k) / HZ)
      }
    }
    postStep = Math.floor(extra * HZ)
    last = r.tick
    if (written)
      for (const attr of [pos, vel, data, plane]) {
        if (begin + written <= capacity) attr.addUpdateRange(begin * attr.itemSize, written * attr.itemSize)
        else attr.clearUpdateRanges()
        attr.needsUpdate = true
      }
  }
  return { update, bounce, rockBurst, aim, drawCrumbs: () => crumbs.draw(clock.value) }
}
