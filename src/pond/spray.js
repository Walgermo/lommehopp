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
  modelViewMatrix,
  mix,
  max,
  min,
  length,
  smoothstep,
  exp,
  clamp,
  select,
  Discard,
  positionLocal,
} from 'three/tsl'
import { DT, HZ, FINISH, height, slope } from './physics.js'
import { softPointDisc } from '../gpu/point-soft.js'

const { sin: msin, cos: mcos, min: mmin, max: mmax, PI } = Math
const span = 44 // Samples from each edge retained in the unbroken sheet.

// Compact noise for sheet lace (noise.glsl subset).
const hash12 = Fn(([p]) => {
  const n = p.x.add(p.y.mul(57)).mul(12.9898)
  return float(0).add(n.sin().mul(43758.5453).fract())
})

const valueNoise = Fn(([p]) => {
  const i = p.floor()
  const f = p.fract()
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  return mix(
    mix(hash12(i), hash12(i.add(vec2(1, 0))), u.x),
    mix(hash12(i.add(vec2(0, 1))), hash12(i.add(vec2(1, 1))), u.x),
    u.y,
  )
})

const valueNoiseD = Fn(([p]) => {
  const i = p.floor()
  const f = p.fract()
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10))
  const du = float(30).mul(f).mul(f).mul(f.mul(f.sub(2)).add(1))
  const a = hash12(i)
  const b = hash12(i.add(vec2(1, 0)))
  const c = hash12(i.add(vec2(0, 1)))
  const d = hash12(i.add(vec2(1, 1)))
  const k1 = b.sub(a),
    k2 = c.sub(a),
    k3 = a.sub(b).sub(c).add(d)
  return vec3(
    a.add(k1.mul(u.x)).add(k2.mul(u.y)).add(k3.mul(u.x).mul(u.y)),
    du.mul(vec2(k1.add(k3.mul(u.y)), k2.add(k3.mul(u.x)))),
  )
})

function particles(root, count, softPoints = false) {
  const capacity = count * HZ
  const geo = new T.BufferGeometry()
  function buffer(name, size) {
    const b = new T.BufferAttribute(new Float32Array(capacity * size), size).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name, b)
    return b
  }
  const pos = buffer('position', 3),
    speed = buffer('speed', 3),
    birth = buffer('birth', 4)
  const clock = uniform(0),
    pixels = uniform(1)

  const speedAttr = attribute('speed', 'vec3')
  const birthAttr = attribute('birth', 'vec4')
  const streakV = varying(vec2(), 'sprayStreak')
  const lightV = varying(vec3(), 'sprayLight')

  const mat = new T.PointsNodeMaterial({
    transparent: true,
    depthWrite: false,
    sizeAttenuation: true,
  })

  // Ballistic position in local space for PointsNodeMaterial.positionNode
  mat.positionNode = Fn(() => {
    const age = clock.sub(birthAttr.x)
    const t = age.div(max(0.01, birthAttr.y))
    const fog = birthAttr.w.greaterThan(1.5)
    const drag = select(fog, float(4), float(1.45))
    const travel = float(1).sub(exp(drag.mul(age).negate())).div(drag)
    const p = positionLocal.add(speedAttr.mul(travel)).toVar()
    const g = select(fog, float(4), select(birthAttr.w.greaterThan(0.5), float(12), float(30)))
    p.y.subAssign(g.mul(age.sub(travel)).div(drag))
    return p
  })()

  mat.sizeNode = Fn(() => {
    const age = clock.sub(birthAttr.x)
    const t = age.div(max(0.01, birthAttr.y))
    const fog = birthAttr.w.greaterThan(1.5)
    const drag = select(fog, float(4), float(1.45))
    const travel = float(1).sub(exp(drag.mul(age).negate())).div(drag)
    const p = positionLocal.add(speedAttr.mul(travel)).toVar()
    const g = select(fog, float(4), select(birthAttr.w.greaterThan(0.5), float(12), float(30)))
    p.y.subAssign(g.mul(age.sub(travel)).div(drag))
    const v = modelViewMatrix.mul(vec4(p, 1))
    const depth = max(0.01, v.z.negate())
    const opacity = float(1).sub(smoothstep(0.38, 1, t)).mul(smoothstep(0.75, 1.8, depth))
    const dead = t.lessThan(0).or(t.greaterThanEqual(1)).or(opacity.lessThan(0.001))
    const d = birthAttr.z.mul(select(fog, float(1).add(t.mul(2.7)), float(1)))
    const vel = speedAttr.mul(float(1).sub(drag.mul(travel))).toVar()
    vel.y.subAssign(g.mul(travel))
    const cam = modelViewMatrix.mul(vec4(vel, 0)).xyz
    const motion = cam.xy.add(v.xy.mul(cam.z).div(depth)).mul(vec2(1, -1))
    const tail = select(birthAttr.w.lessThan(0.5), min(0.018, length(motion).mul(0.0015)), float(0))
    streakV.assign(motion.div(max(0.001, length(motion))).mul(tail).div(d.add(tail)))
    lightV.assign(vec3(birthAttr.w, opacity, smoothstep(0.013, 0.048, d)))
    // WebGPU point size is 1px on native backend; sizeNode still helps WebGL2 backend.
    return select(dead, float(1.35), clamp(pixels.mul(d.add(tail)).div(depth), 1.35, 128))
  })()

  // gap: gl_PointCoord / streak shaping needs Sprite instancing on WebGPU (1px points).
  // Portable approximation: tint + opacity from birth kind / age via lightV.
  mat.colorNode = Fn(() => {
    const tint = vec3(0.91, 0.97, 1).toVar()
    If(lightV.x.lessThan(0.5), () => {
      tint.assign(mix(vec3(1), mix(vec3(0.038, 0.24, 0.33), vec3(0.91, 0.97, 1), 0.55), lightV.z))
    })
    return tint
  })()
  mat.opacityNode = Fn(() => {
    const a = lightV.y.toVar()
    If(lightV.x.greaterThan(1.5), () => {
      a.assign(a.mul(0.17))
    }).Else(() => {
      If(lightV.x.lessThan(0.5), () => {
        a.mulAssign(float(1).sub(lightV.z.mul(0.52)))
      })
    })
    // Soft disc on WebGL; native WebGPU points are 1px (see softPoints).
    return softPoints ? a.mul(softPointDisc()) : a
  })()

  const cloud = new T.Points(geo, mat)
  cloud.frustumCulled = false
  cloud.renderOrder = 5
  const size = new T.Vector2()
  cloud.onBeforeRender = (renderer, scene, camera) => {
    pixels.value = renderer.getDrawingBufferSize(size).y * 0.5 * camera.projectionMatrix.elements[5]
  }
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
    geo.setDrawRange(0, mmin(total, capacity))
    const start = uploaded % capacity,
      n = total - uploaded
    for (const key in geo.attributes) {
      const a = geo.attributes[key]
      if (start + n <= capacity) a.addUpdateRange(start * a.itemSize, n * a.itemSize)
      else a.addUpdateRange(0, capacity * a.itemSize)
      a.needsUpdate = true
    }
    uploaded = total
  }
  function reset() {
    total = uploaded = expires = 0
    cloud.visible = false
  }
  return { drop, draw, reset }
}

function sheet(root, low) {
  const rows = low ? 5 : 9
  const geo = new T.PlaneGeometry(1, 1, 2 * span, rows)
  const pos = geo.attributes.position.setUsage(T.DynamicDrawUsage)
  const film = new T.BufferAttribute(new Float32Array(pos.count * 3), 3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('film', film)

  const filmAttr = attribute('film', 'vec3')
  const waterV = varying(vec3(), 'sheetWater')

  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.side = T.DoubleSide
  mat.forceSinglePass = true

  mat.positionNode = Fn(() => {
    waterV.assign(filmAttr)
    return positionLocal
  })()

  mat.fragmentNode = Fn(() => {
    const water = waterV
    const p = water.xy.mul(vec2(15, 23)).toVar()
    p.addAssign(valueNoise(p.mul(0.28)).mul(0.84))
    const d = valueNoiseD(p)
    const ripple = valueNoise(p.mul(vec2(2.4, 4.7)).add(d.x.mul(1.4)))
    const fine = valueNoise(p.mul(vec2(5.2, 8.1)).add(ripple))
    const lace = d.x.mul(0.49).add(ripple.mul(0.35)).add(fine.mul(0.16))
    const crest = smoothstep(0.85, 0.98, water.y)
    const holes = smoothstep(0.16, 0.51, lace.sub(water.y.mul(water.y).mul(0.33)))
    const glint = smoothstep(0.4, 0.76, ripple.mul(0.58).add(fine.mul(0.42)).add(d.y.mul(0.28)).sub(d.z.mul(0.22)))
    const c = mix(vec3(0.036, 0.31, 0.42), vec3(0.76, 0.94, 1), glint).toVar()
    c.addAssign(vec3(1, 0.9, 0.76).mul(float(0.46).mul(smoothstep(0.73, 0.9, lace)).add(crest)))
    // Harden alpha so a failed Discard / sparse lace cannot leave a grey pool-wide facet.
    If(water.z.lessThan(0.02), () => {
      Discard()
    })
    const a = water.z.mul(holes).mul(float(0.38).add(glint.mul(0.62)).add(crest.mul(0.28)))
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
    const crash = (r.tick - r.crashAt) * DT
    mesh.visible = !!r.entryAt && (r.crashAt ? crash < 0.71 : !r.exitAt || r.tick - r.exitAt < span)
    if (!mesh.visible) return
    for (let i = -span; i <= span; i++) {
      const age = Math.abs(i)
      const t = age * DT
      const sign = i < 0 ? -1 : 1
      const h = history[(r.tick - age + history.length) % history.length]
      const travel = (1 - Math.exp(-1.45 * t)) / 1.45
      const a = (i * PI) / span
      const lobe = 0.58 + 0.18 * mcos(2 * a) + 0.15 * mcos(7 * a) + 0.1 * msin(11 * a) + 0.08 * msin(19 * a)
      for (let j = 0; j <= rows; j++) {
        const f = j / rows
        const k = span + i + j * (2 * span + 1)
        if (r.crashAt) {
          const u = crash / 0.71
          // Keep crash sheet compact — large rim spanned half the pool as a grey triangle.
          const rim = (0.18 + 1.05 * u + f * f * 0.95 * u + 0.14 * lobe) * (1 + 0.05 * msin(13 * a + 4 * f))
          const lift = 9 * u * (1 - u) * lobe
          pos.setXYZ(k, r.x + rim * mcos(a), -0.08 + lift * f, -r.s + rim * msin(a))
          film.setXYZ(k, 2 * a + 0.27 * msin(7 * a) * f, f, mmin(1, u * 9, (1 - u) * 2.1))
        } else {
          const strength = sign < 0 ? h.left : h.right
          const lateral = 0.16 + strength * travel * (5.7 + 1.3 * msin(PI * f) - 0.8 * f)
          const behind = 0.05 + t * h.v * 0.08 + (1 - f) * 0.18
          const lift = 5.5 * strength * f * travel - (30 * (t - travel)) / 1.45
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

export function createSpray(scene, { mobile, tier, reduced, softPoints = false }) {
  const root = new T.Group()
  root.name = 'pondSpray'
  scene.add(root)
  const low = mobile || tier === 0
  const count = low ? 20 : tier === 2 ? 56 : 42
  const cloud = particles(root, count, softPoints)
  const drawSheet = sheet(root, low)
  const celebrate = confetti(root, low)
  const history = Array.from({ length: span + 1 }, () => ({}))
  let seed
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function emit(r, h, tick) {
    seed = Math.imul(tick, 331799)
    const time = tick * DT
    const crash = tick - r.crashAt
    const budget = reduced?.matches ? Math.floor(count * 0.56) : count
    if (r.crashAt && crash >= 0) {
      if (crash >= 0.28 * HZ) return
      for (let j = 0; j < budget * 2; j++) {
        const a = rand() * 2 * PI
        const mist = j % 9 === 0
        const force = 1 - crash * DT * 1.7
        const spread = force * (2 + rand() * 7.8)
        const lift = force * (6 + rand() * 11.2 + 1.8 * mcos(7 * a))
        cloud.drop(
          h.x + 0.36 * mcos(a),
          0.03,
          -h.s + 0.36 * msin(a),
          spread * mcos(a) + 0.29 * h.vx,
          lift,
          spread * msin(a) - 0.29 * h.v,
          time,
          0.65 + 0.34 * rand(),
          mist ? 0.24 + rand() * 0.47 : 0.012 + 0.072 * rand() ** 4,
          mist ? 2 : 0,
        )
      }
      return
    }
    const snow = !h.wet
    const n = snow ? Math.ceil(0.19 * budget) : budget
    const floor = height(h.s),
      grade = slope(h.s)
    for (let j = 0; j < n; j++) {
      const side = j % 2 ? 1 : -1
      const force = side === 1 ? h.right : h.left
      const mist = j % (snow ? 7 : 9) === 0
      const behind = snow ? 0.48 + 0.57 * rand() : rand() * 0.86 - 0.16
      const spread = side * force * (snow ? 0.72 + 1.5 * rand() : 2.4 + 5.9 * rand())
      const speed = h.v * (0.02 + rand() * 0.4)
      const launch = force * (snow ? 0.8 + rand() * 2.5 : 1.2 + 6.1 * rand())
      const size = mist ? 0.12 + 0.2 * rand() : 0.008 + 0.045 * rand() ** 5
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
      const f = 1 / (r.tick - tick + 1)
      h.s = prev.s + (r.s - prev.s) * f
      h.x = prev.x + (r.x - prev.x) * f
      h.v = prev.v + (r.v - prev.v) * f
      h.vx = prev.vx + (r.vx - prev.vx) * f
      h.roll = prev.roll + (r.roll - prev.roll) * f
      const yaw = Math.atan2(h.vx, h.v)
      h.c = mcos(yaw)
      h.d = msin(yaw)
      h.wet = !!r.entryAt && tick >= r.entryAt && (!r.exitAt || tick < r.exitAt)
      const entry = h.wet ? 0.6 * Math.exp(-13 * (tick - r.entryAt) * DT) : 0
      const base =
        (0.37 + 0.035 * h.v + entry + 0.35 * r.danger) *
        (0.98 + 0.058 * msin(h.s * 1.78) + 0.024 * mcos(h.s * 3.3))
      h.left = base * mmax(0.46, 1 + 2.63 * h.roll)
      h.right = base * mmax(0.46, 1 - 2.63 * h.roll)
      emit(r, h, tick)
    }
    if (last !== r.tick) drawSheet(r, history)
    last = r.tick
    cloud.draw(now)
  }
  function dispose() {
    scene.remove(root)
    for (const item of root.children) {
      item.geometry.dispose()
      item.material.dispose()
      if (item.isInstancedMesh) item.dispose()
    }
  }
  return { update, reset, dispose }
}
