import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraProjectionMatrix,
  dot,
  float,
  mix,
  modelViewMatrix,
  positionGeometry,
  smoothstep,
  texture3D,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { billboardGeometry, particleCenter } from '../../gpu/billboards.js'
import { rng } from '../../alpine.js'
import { HZ, START } from './physics.js'
import { chimneyPosition, ROOF_CUT, ERUPT, APEX, FINALE } from './chimney.js'

const { sin, cos, max, exp } = Math
const { smoothstep: ease } = T.MathUtils

// A slice travelling through a repeating volume. The outer eddies roll
// together, the finer billows climb independently through their carrier.
function smokeShader(data) {
  const rand = rng(820)
  const noise = new T.Data3DTexture(
    Uint8Array.from({ length: 32 ** 3 }, () => rand() * 256),
    32,
    32,
    32,
  )
  noise.format = T.RedFormat
  noise.minFilter = noise.magFilter = T.LinearFilter
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping
  noise.needsUpdate = true
  const field = (p) => texture3D(noise, p.div(32)).r.sub(0.5)
  return Fn(() => {
    const p = uv().mul(2).sub(1)
    const a = vec3(p.mul(1.85), data.x)
    const roll = field(a)
    const fold = field(a.mul(2.05).add(roll.mul(1.65)))
    const veil = field(a.mul(4.7).add(fold.mul(2.9)))
    const cloud = roll.mul(0.47).add(fold.mul(0.25)).add(veil.mul(0.12))
    const r = dot(p, p)
    const mass = float(0.63).sub(r).add(cloud)
    const alpha = smoothstep(0, 0.62, mass).mul(smoothstep(0.72, 1, r).oneMinus())
    // Warm scattering from below, cold rim from the sky. Use the local
    // density gradient for self-shadow instead of a constant grey sprite.
    const rim = field(a.add(vec3(-0.22, 0.34, 0.09))).sub(roll)
    const light = rim.mul(1.7).add(mass.mul(-0.47)).add(0.44).saturate()
    const soot = mix(vec3(0.015, 0.012, 0.013), vec3(0.19, 0.27, 0.42), light.mul(data.z))
    const glow = vec3(1.65, 0.32, 0.033).mul(light.add(0.14)).mul(data.y)
    return vec4(soot.add(glow), alpha.mul(data.w))
  })()
}

// Separate additive glints from the alpha-composited soot. Project
// each ember's long axis along its actual path across the current lens.
function batch(scene, count, fire) {
  const buffer = (n) =>
    new T.InstancedBufferAttribute(new Float32Array(count * n), n).setUsage(T.DynamicDrawUsage)
  const center = buffer(3),
    shape = buffer(4),
    ink = buffer(4)
  const geometry = billboardGeometry({ particleCenter: center, chimneyShape: shape, chimneyInk: ink })
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  if (fire) mat.blending = T.AdditiveBlending
  const data = varying(vec4(), 'chimneyData')
  mat.vertexNode = Fn(() => {
    const eye = modelViewMatrix.mul(vec4(particleCenter, 1))
    const m = attribute('chimneyShape', 'vec4')
    const p = positionGeometry.xy.mul(m.xy)
    const offset = vec2(dot(p, vec2(m.z, m.w.negate())), dot(p, m.wz))
    const shade = attribute('chimneyInk', 'vec4')
    const size = m.x.max(m.y).max(0.05)
    const fade = smoothstep(size.mul(0.37), size.mul(0.83), eye.z.negate())
    data.assign(vec4(shade.rgb, shade.a.mul(fade)))
    return cameraProjectionMatrix.mul(vec4(eye.xy.add(offset), eye.zw))
  })()
  mat.fragmentNode = fire
    ? Fn(() => {
        const p = uv().mul(2).sub(1)
        const core = float(1).sub(dot(p, p)).max(0)
        const alpha = core.pow(3).mul(0.13).add(core.pow(17))
        return vec4(data.rgb, alpha.mul(data.a))
      })()
    : smokeShader(data)
  const mesh = new T.Mesh(geometry, mat)
  mesh.name = fire ? 'Hytta · pipegnister' : 'Hytta · piperøyk'
  mesh.visible = mesh.frustumCulled = false
  mesh.renderOrder = fire ? 4 : 3
  scene.add(mesh)
  geometry.instanceCount = 0
  return {
    draw(x, y, z, w, h, angle, r, g, b, alpha) {
      if (alpha < 0.003 || geometry.instanceCount >= count) return
      const i = geometry.instanceCount++
      center.setXYZ(i, x, y, z)
      shape.setXYZW(i, w, h, cos(angle), sin(angle))
      ink.setXYZW(i, r, g, b, alpha)
    },
    flush() {
      const n = geometry.instanceCount
      mesh.visible = n > 0
      if (n) center.needsUpdate = shape.needsUpdate = ink.needsUpdate = true
    },
    reset() {
      geometry.instanceCount = 0
    },
  }
}

export function chimneyFX({ scene, camera, rider, reduced, mobile, tier }) {
  const low = mobile || !tier
  const count = reduced ? 12 : low ? 88 : 176
  const clouds = reduced ? 6 : low ? 11 : 18
  const gap = low ? 0.026 : 0.012
  const wake = reduced ? 6 : Math.ceil(0.22 / gap)
  const soot = batch(scene, clouds + wake, false)
  const sparks = batch(scene, count + 1, true)
  const vent = chimneyPosition(ERUPT, new T.Vector3())
  const random = rng(7613)
  const motes = Array.from({ length: count }, () => ({
    a: random() * Math.PI * 2,
    q: random(),
    p: random(),
    s: random(),
    u: random(),
  }))
  const pos = new T.Vector3()
  let primed = false
  return (r) => {
    soot.reset()
    sparks.reset()
    const t = (r.tick - r.chimneyAt) / HZ
    if (!primed && r.s === START) {
      // Compile against the actual lens, never the room reflection probe.
      for (const draw of [soot, sparks]) draw.draw(0, -100, 0, 0, 0, 0, 0, 0, 0, 1)
      primed = true
    } else if (r.chimneyAt && t >= 0 && t < FINALE) {
      const roof = t >= ROOF_CUT
      const age = roof ? t - ERUPT : t - 0.27
      const x = roof ? vent.x : r.x * (1 - t * 0.4)
      const y = roof ? vent.y : 0.56
      const z = roof ? vent.z : -48.76
      const power = reduced ? 0.45 : 1
      const rise = ease(age, -0.13, 0.04)
      const heat = rise * exp(-max(age, 0) * 5)
      const drift = max(0, age)
      // The vent breathes before the burst. The first trailing puffs rise
      // with the toy. After the cut, billows split to either side of it.
      for (let i = 0; i < clouds; i++) {
        const { a, q, p, s, u } = motes[i]
        const wisp = roof && i < 4
        const life = age + (wisp ? 0.66 : 0.11) - p * (wisp ? 0.23 : 0.22)
        if (life < 0) continue
        const lift = life / (1 + life)
        const radius = (0.06 + lift * (wisp ? 0.23 : 0.66) * power) * (0.55 + u)
        const angle = a + lift * 2.3
        const width = (0.18 + lift * (wisp ? 0.49 : 1.46)) * (0.76 + q * 0.66)
        const fade = 1 - ease(life, wisp ? 0.45 : 0.28, wisp ? 1.2 : 1.55)
        const alpha = fade * ease(life, 0, 0.12) * (wisp ? 0.32 : 0.68) * (low ? 1.15 : 1)
        const high = lift * (wisp ? 1.34 : 0.55 + 1.97 * s)
        const flow = cos(angle) * radius + life * life * 0.32
        soot.draw(
          x + flow,
          y + high,
          z + sin(angle) * radius,
          width,
          width * 1.22,
          angle,
          a * 3 + life * 1.15,
          heat * (wisp ? 0.1 : 1.42 - high * 0.47),
          roof ? 1 : 0.29,
          alpha,
        )
      }
      if (!roof) {
        const origin = rider.position
        for (let i = 0; i < 6; i++) {
          const { a, p, s } = motes[i]
          const size = 0.31 + drift * 0.78
          soot.draw(
            origin.x + sin(a) * 0.09,
            origin.y + p * 0.13,
            origin.z + 0.16 + s * 0.13,
            size,
            size * 1.16,
            a + drift * 2.1,
            a + drift * 1.6,
            heat * 0.36,
            0.19,
            ease(age, -0.076, 0.084) * 0.86,
          )
        }
      } else if (!reduced && t < APEX) {
        // A wake of torn smoke just behind the binding. Emit in fixed
        // simulation slots so every replay takes exactly the same path.
        const last = Math.floor(age / gap)
        for (let i = max(0, last - wake + 1); i <= last; i++) {
          const { a, p, q } = motes[i % count]
          const life = age - i * gap
          const alpha = ease(life, 0, 0.027) * (1 - ease(life, 0.046, 0.22)) * (1 - ease(t, ERUPT, APEX))
          const width = 0.076 + life * (0.58 + p)
          chimneyPosition(ERUPT + i * gap, pos)
          soot.draw(
            pos.x + life * sin(a) * 0.41,
            pos.y,
            pos.z,
            width,
            width + 0.22,
            q * 0.88 - 0.44,
            a + life * 2,
            0.32,
            1,
            alpha * (low ? 0.52 : 0.31),
          )
        }
      }
      sparks.draw(x, y + 0.11, z, 1.1, 1.35, 0, 2.6, 0.78, 0.12, heat * power)
      const view = camera.matrixWorldInverse.elements
      for (let i = 0; i < count; i++) {
        const { a, q, p, s, u } = motes[i]
        const trail = roof && i % 3 !== 2
        const birth = trail ? ((APEX - ERUPT) * (i + p)) / count : 0.21 * p - 0.03
        const life = age - birth
        const duration = 0.37 + s * 0.83
        if (life <= 0 || life >= duration) continue
        if (trail) chimneyPosition(ERUPT + birth, pos)
        else pos.set(x, y + 0.04, z)
        const velocity = (trail ? 0.87 : 3.26) * (0.3 + u) * power
        const vx = cos(a) * velocity
        const vz = sin(a) * velocity
        const vy = (trail ? 0.24 : 2.6 + 4.8 * q) * power
        const drag = exp(-life * 2.3)
        const travel = (1 - drag) / 2.3
        const dy = vy * drag - life * 3.2
        const across = view[0] * vx * drag + view[4] * dy + view[8] * vz * drag
        const up = view[1] * vx * drag + view[5] * dy + view[9] * vz * drag
        const width = (0.011 + 0.024 * s) * (trail ? 1.38 : 1)
        const span = width + Math.hypot(across, up) * 0.037
        const fade = ease(life, 0, 0.07) * (1 - ease(life, 0.14, duration)) * (1 - ease(t, APEX, FINALE))
        const twinkle = reduced ? 1 : 0.8 + 0.2 * sin(a + life * 21)
        // Flecks near the apex pick up the green of the aurora.
        const green = trail ? ease(ERUPT + birth, ERUPT + 0.5, APEX) * u : 0
        sparks.draw(
          pos.x + vx * travel,
          pos.y + vy * travel - 1.6 * life * life,
          pos.z + vz * travel,
          span,
          width,
          Math.atan2(up, across),
          5.4 - green * 5,
          0.45 + 2.5 * q * drag + green * 3.3,
          0.06 + u * 0.35 + green * 2.6,
          fade * twinkle,
        )
      }
    }
    soot.flush()
    sparks.flush()
  }
}
