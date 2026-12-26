import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraProjectionMatrix,
  dot,
  float,
  modelViewMatrix,
  positionGeometry,
  smoothstep,
  uv,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import { billboardGeometry, particleCenter } from '../../gpu/billboards.js'
import { smokeNoise, smokeShader, volumePlume } from '../../gpu/plume.js'
import { metal, extreme } from './profile.js'
import { rng } from '../../alpine.js'
import { HZ, START } from './physics.js'
import { chimneyPosition, ROOF_CUT, ERUPT, APEX, FINALE } from './chimney.js'
import { transparentFocus } from '../../gpu/transparent-focus.js'

const { sin, cos, max, exp } = Math
const { smoothstep: ease } = T.MathUtils

// Separate additive glints from the alpha-composited soot. Project
// each ember's long axis along its actual path across the current lens.
function batch(scene, count, noise) {
  const fire = !noise
  const buffer = (n) =>
    new T.InstancedBufferAttribute(new Float32Array(count * n), n).setUsage(T.DynamicDrawUsage)
  const center = buffer(3),
    shape = buffer(4),
    ink = buffer(4)
  const geometry = billboardGeometry({ particleCenter: center, chimneyShape: shape, chimneyInk: ink })
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  if (fire) {
    mat.blending = T.AdditiveBlending
    transparentFocus(mat)
  }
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
    : smokeShader(data, noise)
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
  const detailed = metal && extreme && !reduced
  const count = reduced ? 12 : low ? 88 : detailed ? 360 : 176
  const clouds = reduced ? 6 : low ? 11 : 18
  const gap = low ? 0.026 : 0.012
  const wake = reduced ? 6 : Math.ceil(0.22 / gap)
  const noise = smokeNoise(rng(820))
  const soot = batch(scene, clouds + wake, noise)
  const sparks = batch(scene, count + 1)
  const plume = detailed ? volumePlume(noise) : null
  if (plume) {
    plume.mesh.name = 'Hytta · skorsteinstrekk'
    plume.mesh.renderOrder = 2
    scene.add(plume.mesh)
  }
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
    if (plume) {
      plume.mesh.visible = false
      plume.mesh.frustumCulled = true
    }
    const t = (r.tick - r.chimneyAt) / HZ
    if (!primed && r.s === START) {
      // Compile against the actual lens, never the room reflection probe.
      for (const draw of [soot, sparks]) draw.draw(0, -100, 0, 0, 0, 0, 0, 0, 0, 1)
      if (plume) {
        plume.mesh.visible = true
        plume.mesh.frustumCulled = false
        plume.mesh.position.set(0, -100, 0)
      }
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
      const wisps = plume && roof ? 0.61 + 0.39 * ease(age, 0.07, 0.46) : 1
      // The compressed column swells before the skier breaks through.
      // Keep it behind the toy, with the bottom just inside the pipe.
      if (plume && roof && age < 0.52) {
        const pressure = ease(age, -0.17, 0.1)
        const radius = 0.21 + pressure * 0.17 + drift * 0.54
        const halfHeight = 0.2 + pressure * 0.06 + drift * 0.65
        plume.mesh.visible = true
        plume.mesh.position.set(x + 0.04 + drift * 0.48, y + halfHeight - 0.08, z - 0.045)
        plume.mesh.scale.set(radius, halfHeight, radius)
        plume.phase.value = age
        plume.heat.value = heat + 0.14 * ease(age, -0.31, -0.08)
        plume.opacity.value = (0.35 + 0.32 * pressure) * (1 - ease(age, 0.05, 0.52))
        plume.subject.value.copy(rider.position)
        plume.clearance.value = 0.125 * ease(age, -0.045, -0.012)
      }
      // The vent breathes before the burst. The first trailing puffs rise
      // with the toy. After the cut, billows split to either side of it.
      for (let i = 0; i < clouds; i++) {
        const { a, q, p, s, u } = motes[i]
        const wisp = roof && i < 4
        if (wisp && !reduced) {
          // Stagger the four puffs along one rising column. The older smoke
          // catches the crosswind, rolls over and thins out above the flue.
          const life = age + 0.24 + i * 0.19
          if (life <= 0 || life >= 1.42) continue
          const lift = life / (1 + life)
          const wind = life * lift
          const turn = life * 8.1 + i * 0.48
          const curl = sin(turn) * lift
          const width = 0.23 + 0.78 * lift
          soot.draw(
            x + 1.64 * wind + 0.22 * curl,
            y + 1.65 * lift - 0.16 * lift * cos(turn),
            z - 0.08 - 0.19 * lift,
            width,
            width * (1.22 + 0.78 * lift),
            -2.28 * lift + 0.4 * curl,
            a * 3 + life * 1.64,
            heat * 0.34 * (1 - ease(life, 0.16, 0.68)),
            0.74 + lift,
            wisps * ease(life, 0, 0.15) * (1 - ease(life, 0.24, 1.42)) * 0.58,
          )
          continue
        }
        const life = age + (wisp ? 0.66 : 0.11) - p * (wisp ? 0.23 : 0.22)
        if (life < 0) continue
        const lift = life / (1 + life)
        const radius = (0.06 + lift * (wisp ? 0.23 : 0.66) * power) * (0.55 + u)
        const angle = a + lift * 2.3
        const width = (0.18 + lift * (wisp ? 0.49 : 1.46)) * (0.76 + q * 0.66)
        const fade = 1 - ease(life, wisp ? 0.45 : 0.28, wisp ? 1.2 : 1.55)
        const alpha = wisps * fade * ease(life, 0, 0.12) * (wisp ? 0.32 : 0.68) * (low ? 1.15 : 1)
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
          // Shed alternating vortices from the ski edges. Curl the two
          // streams apart as they cool and drift downwind.
          const turn = i * gap * 13 + life * 19
          const shed = detailed ? (i % 2 ? 1 : -1) * life * 0.49 : 0
          chimneyPosition(ERUPT + i * gap, pos)
          soot.draw(
            pos.x + life * sin(a) * 0.41 + shed * cos(turn),
            pos.y + Math.abs(shed) * 0.7,
            pos.z + shed * sin(turn),
            width,
            width + 0.22,
            q * 0.88 - 0.44,
            a + life * 2,
            detailed ? 0.52 * exp(-life * 11) : 0.32,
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
        // Small flakes shed speed faster, then drift with the plume.
        const resistance = reduced ? 2.3 : 3.7 - 2.12 * s
        const drag = exp(-life * resistance)
        const travel = (1 - drag) / resistance
        const wind = roof && !reduced ? 0.45 * (1 - s) : 0
        const dx = vx * drag + wind * (1 - drag)
        const dy = vy * drag - life * 3.2
        const across = view[0] * dx + view[4] * dy + view[8] * vz * drag
        const up = view[1] * dx + view[5] * dy + view[9] * vz * drag
        const width = (0.011 + 0.024 * s) * (trail ? 1.38 : 1)
        const span = width + Math.hypot(across, up) * 0.037
        const fade = ease(life, 0, 0.07) * (1 - ease(life, 0.14, duration)) * (1 - ease(t, APEX, FINALE))
        const twinkle = reduced ? 1 : 0.8 + 0.2 * sin(a + life * 21)
        // Flecks near the apex pick up the green of the aurora.
        const green = trail ? ease(ERUPT + birth, ERUPT + 0.5, APEX) * u : 0
        // Incandescent flakes cool from white-yellow to red and finally
        // become a faint silhouette picking up the sky near the apex.
        const hot = reduced ? 0 : (1 - ease(life, 0, 0.27)) * (1 - green)
        const cool = reduced ? 0 : ease(life, duration * 0.22, duration * 0.94)
        sparks.draw(
          pos.x + vx * travel + wind * (life - travel),
          pos.y + vy * travel - 1.6 * life * life,
          pos.z + vz * travel,
          span,
          width,
          Math.atan2(up, across),
          (5.4 - green * 5) * (1 - cool * 0.83),
          0.45 + 2.5 * q * drag + green * 3.3 + 1.4 * hot - 0.4 * cool,
          0.06 + u * 0.35 + green * 2.6 + 0.48 * hot,
          fade * twinkle,
        )
      }
    }
    soot.flush()
    sparks.flush()
  }
}
