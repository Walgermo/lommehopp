import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraProjectionMatrix,
  float,
  mix,
  modelViewMatrix,
  positionGeometry,
  positionLocal,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { assets } from '../../core/assets.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { billboardGeometry, particleCenter, softDisc } from '../../gpu/billboards.js'
import { batch, buffer } from '../../gpu/particle-batch.js'
import { fb3 } from '../../gpu/noise.js'
import { language } from '../../i18n.js'
import { FIREWORKS } from './layout.js'
import { HZ, START } from './physics.js'
import { BURN, CEILING, COLOURS, HOLD, along, fireworksShow, ignition, roomFold } from './fireworks-show.js'
import { transparentFocus } from '../../gpu/transparent-focus.js'

const { abs, min, max, sin, cos, exp, sqrt, PI } = Math
const ease = (x, a, b) => T.MathUtils.smoothstep(x, a, b)

// Deterministic per-particle noise. Replays and seeks draw the same sparks.
function hash(n) {
  const x = sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

// The pine crate from tools/hytta/fireworks.py, merged into one draw with
// its baked occlusion. The charring and the glowing seams are procedural.
function crateModel(gltf, silhouette) {
  const parts = []
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    const g = new T.BufferGeometry()
    g.setAttribute('position', mesh.geometry.attributes.position.clone())
    g.setAttribute('normal', mesh.geometry.attributes.normal.clone())
    g.setAttribute('color', mesh.geometry.attributes.color.clone())
    g.setIndex(mesh.geometry.index.clone())
    parts.push(g.applyMatrix4(mesh.matrixWorld))
  })
  const geometry = mergeGeometries(parts)
  const burn = uniform(0),
    heat = uniform(0)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.74 })
  const p = positionLocal
  const grain = fb3(vec2(p.x.mul(9).add(p.z.mul(23)), p.y.mul(61)))
  const scorch = fb3(vec2(p.x.add(p.z), p.y).mul(14))
  // Fire climbs from the fuses down the tubes and out through the slats.
  const char = smoothstep(0.25, 0.75, scorch.add(burn.mul(1.35)).sub(0.62).add(p.y.mul(burn).mul(0.9)))
  const paint = attribute('color', 'vec3')
  material.colorNode = mix(paint.mul(grain.mul(0.35).add(0.83)), vec3(0.018, 0.014, 0.012), char)
  material.roughnessNode = mix(float(0.74), float(0.95), char)
  const seam = smoothstep(0.42, 0.5, fb3(vec2(p.x.mul(40).add(p.z.mul(31)), p.y.mul(37))))
  material.emissiveNode = vec3(2.6, 0.62, 0.08).mul(seam).mul(char).mul(heat)
  if (silhouette) material.depthNode = silhouette.depthNode
  const mesh = new T.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.name = 'Hytta · fyrverkerikasse'

  // The printed label across the middle slat faces the room.
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 80
  const g = canvas.getContext('2d')
  g.fillStyle = '#b81f17'
  g.fillRect(0, 0, 512, 80)
  g.fillStyle = '#f4c13c'
  g.fillRect(0, 58, 512, 22)
  g.textAlign = 'center'
  g.fillStyle = '#fff3d6'
  g.font = 'italic bold 44px "Racing Sans One", Impact, sans-serif'
  g.fillText(language === 'en' ? 'FIREWORKS' : 'FYRVERKERI', 256, 47)
  g.font = 'bold 16px sans-serif'
  g.fillStyle = '#6e1009'
  g.fillText(
    language === 'en' ? '20 SHOTS · KEEP AWAY FROM FIRE' : '20 SKUDD · HOLDES BORTE FRA ILD',
    256,
    75,
  )
  const label = new T.CanvasTexture(canvas)
  label.colorSpace = T.SRGBColorSpace
  label.anisotropy = 4
  const sticker = new T.MeshStandardNodeMaterial({ roughness: 0.58 })
  sticker.colorNode = mix(texture(label).rgb, vec3(0.02), smoothstep(0.3, 0.9, burn))
  const front = new T.Mesh(new T.PlaneGeometry(0.46, 0.072), sticker)
  front.position.set(0, 0.136, FIREWORKS.d / 2 + 0.0015)
  mesh.add(front)
  return { mesh, burn, heat }
}

// Incandescent colour for a normalised temperature. The quadratic fit to a
// blackbody ramp follows the fuel-air fireball study in gokayfem/glsl-studies
// (MIT): dull red embers, orange flame and a yellow-white core above 1.
export function blackbody(x, out = [0, 0, 0]) {
  const t = max(x, 0)
  const t2 = t * t
  out[0] = 5.8 * t2
  out[1] = 1.67 * t2 * t2
  out[2] = 0.22 * t2 * t2 * t2
  return out
}
const blackbodyNode = (x) => {
  const t = x.max(0)
  const t2 = t.mul(t)
  return vec3(t2.mul(5.8), t2.mul(t2).mul(1.67), t2.mul(t2).mul(t2).mul(0.22))
}

// One camera-facing quad per particle. The CPU writes the per-frame state,
// so seeking or replaying only re-evaluates the script. Sparks are drawn as
// streaks: the quad spans the head and a tail one exposure back along the
// motion, which reads as motion blur and costs a single instance.
function sprites(scene, camera, name, capacity, { mode, time, pixel }) {
  const centers = buffer(capacity, 3)
  const shape = buffer(capacity, 4)
  const tint = buffer(capacity, 4)
  const motion = buffer(capacity, 3)
  const geometry = billboardGeometry({
    particleCenter: centers,
    shape,
    tint,
    motion,
  })
  const view = camera.matrixWorldInverse.elements
  const material = new T.NodeMaterial()
  material.transparent = true
  material.depthWrite = false
  material.fog = false
  if (mode !== 'smoke') {
    material.blending = T.AdditiveBlending
    transparentFocus(material)
  }
  const look = attribute('shape', 'vec4')
  const colour = varying(vec4(), 'fireworkTint')
  const seed = varying(float(), 'fireworkSeed')
  const corner = positionGeometry.xy
  material.vertexNode = Fn(() => {
    colour.assign(attribute('tint', 'vec4'))
    seed.assign(look.w)
    const head = modelViewMatrix.mul(vec4(particleCenter, 1)).toVar()
    if (mode === 'streak') {
      // motion.xy is the streak's direction in view space, from the head to
      // the tail one exposure back, and motion.z its length. look.x the width.
      const streak = attribute('motion', 'vec3')
      const width = look.x
      const reach = corner.y.add(0.5).mul(streak.z).add(corner.y.mul(width))
      const side = corner.x.mul(width)
      // Keep the quad's winding: corner x maps to the right of the motion.
      const offset = vec4(
        streak.x.mul(reach).add(streak.y.mul(side)),
        streak.y.mul(reach).sub(streak.x.mul(side)),
        0,
        0,
      )
      return cameraProjectionMatrix.mul(head.add(offset))
    }
    // Spin each puff or tongue so no two repeat the same silhouette.
    const c = look.z.cos(),
      s = look.z.sin()
    const turned = vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c)))
    return cameraProjectionMatrix.mul(head.add(vec4(turned.mul(look.xy), 0, 0)))
  })()
  const q = uv().sub(0.5)
  if (mode === 'smoke') {
    // Billowing edges from two octaves of value noise. Puffs thin out at the
    // rim, so overlapping layers read as a volume rather than discs.
    const billow = fb3(
      q
        .mul(3.1)
        .add(seed.mul(17.3))
        .add(vec2(0, time.mul(0.07))),
    )
    const body = smoothstep(0.5, 0.08, q.length().add(billow.sub(0.5).mul(0.34)))
    material.fragmentNode = vec4(colour.rgb, colour.a.mul(body).mul(billow.mul(0.7).add(0.45)))
  } else if (mode === 'flame') {
    // Tongues of flame. tint.r carries the temperature at the base.
    const lick = fb3(vec2(q.x.mul(4), q.y.mul(2.4).sub(time.mul(3.1))).add(seed.mul(9.1)))
    const tongue = smoothstep(
      0.55,
      0.1,
      vec2(q.x.mul(1.6), q.y.mul(0.9).add(0.05)).length().add(lick.sub(0.5).mul(0.46)),
    )
    const heat = colour.r.mul(tongue.mul(0.6).add(0.55))
    material.fragmentNode = vec4(blackbodyNode(heat).mul(colour.g), colour.a.mul(tongue))
  } else {
    // Hot head, cooling tail.
    const disc = smoothstep(0.5, 0.0, vec2(q.x, q.y.mul(0.85)).length())
    material.fragmentNode = vec4(colour.rgb, colour.a.mul(disc.mul(disc)).mul(float(1).sub(uv().y.mul(0.7))))
  }
  const group = batch(scene, name, geometry, material, [centers, shape, tint, motion])
  const mesh = scene.getObjectByName(name)
  mesh.renderOrder = mode === 'smoke' ? 2 : 3
  let n = 0
  return {
    begin() {
      n = 0
    },
    // Streaks: width and tail (x, y, s). Others: size, height, angle, seed.
    put(x, y, s, a0, a1, a2, a3, r, g, b, a) {
      if (n >= capacity || a <= 0.002) return
      centers.setXYZ(n, x, y, -s)
      if (mode === 'streak') {
        // Rotate the world-space tail offset into view space on the CPU.
        const m = view
        const dx = -(m[0] * a1 + m[4] * a2 - m[8] * a3)
        const dy = -(m[1] * a1 + m[5] * a2 - m[9] * a3)
        const len = Math.hypot(dx, dy)
        // Never thinner than about two pixels. A thinner spark keeps its
        // energy by dimming instead of vanishing between the samples.
        const depth = -(m[2] * x + m[6] * y - m[10] * s + m[14])
        const width = max(a0, depth * pixel.value * 2.2)
        a *= max(0.3, a0 / width)
        shape.setXYZW(n, width, 0, 0, 0)
        if (len > 1e-6) motion.setXYZ(n, dx / len, dy / len, len)
        else motion.setXYZ(n, 1, 0, 0)
      } else shape.setXYZW(n, a0, a1, a2, a3)
      tint.setXYZW(n, r, g, b, a)
      n++
    },
    end() {
      geometry.instanceCount = n
      group.flush()
    },
    get n() {
      return n
    },
  }
}

const STAR_LIFE = {
  peony: 1.35,
  crackle: 1.25,
  willow: 2.1,
  ring: 1.15,
  strobe: 1.55,
}

export async function fireworks(ctx) {
  const { scene, reduced, tier, mobile, silhouette } = ctx
  const budget = mobile ? 0.38 : tier === 0 ? 0.55 : tier === 1 ? 0.8 : 1
  const crate = crateModel(await assets.model('/hytta/fyrverkeri.glb'), silhouette)
  crate.mesh.position.set(FIREWORKS.x, 0, -FIREWORKS.s)
  crate.mesh.rotation.y = FIREWORKS.angle
  scene.add(crate.mesh)
  const clock = uniform(0)
  // Angular size of a pixel, for the minimum streak width.
  const pixel = { value: 0.002 }
  const viewport = new T.Vector2()
  const sparks = sprites(scene, ctx.camera, 'Hytta · fyrverkeri gnister', Math.ceil(3600 * budget), {
    mode: 'streak',
    time: clock,
    pixel,
  })
  const flames = sprites(scene, ctx.camera, 'Hytta · fyrverkeri flammer', 110, {
    mode: 'flame',
    time: clock,
  })
  const smoke = sprites(scene, ctx.camera, 'Hytta · fyrverkeri røyk', Math.ceil(300 * max(0.5, budget)), {
    mode: 'smoke',
    time: clock,
  })
  // Both lamps exist from the first frame, so no material recompiles when
  // the crate goes up. A single combined lamp on the cheapest tier.
  const glow = new T.PointLight(0xffa040, 0, 14, 2)
  const flash = new T.PointLight(0xffffff, 0, 18, 2)
  scene.add(glow)
  if (!mobile) scene.add(flash)
  const flashColour = new T.Color()
  const focus = new T.Vector3(FIREWORKS.x, 1.2, -FIREWORKS.s)
  const tmp = [0, 0, 0]
  const rgb = [0, 0, 0]
  const folded = [0, 0, 0]
  const axis = new T.Vector3()
  const env = { fountain: 0, fire: 0 }
  // Smoke puffs, nine numbers each, reused from frame to frame.
  const puffs = []
  let puffCount = 0
  const puff = (x, y, s, t, r0, r1, opacity, seed, rise) => {
    const at = puffCount++ * 9
    puffs[at] = x
    puffs[at + 1] = y
    puffs[at + 2] = s
    puffs[at + 3] = t
    puffs[at + 4] = r0
    puffs[at + 5] = r1
    puffs[at + 6] = opacity
    puffs[at + 7] = seed
    puffs[at + 8] = rise
  }
  const flick = (t, k) => 0.72 + 0.18 * sin(t * 31 + k) + 0.1 * sin(t * 53 + 2 * k)
  let prepared = false

  // The same envelopes feed the lamps, the smoke shading and the camera.
  function envelopes(age) {
    env.fountain = ease(age, 0.02, 0.25) * (1 - ease(age, 3.7, 4.3))
    env.fire = ease(age, 0.35, 2.2) * (1 - 0.75 * ease(age, 8, 11.5)) * (1 - ease(age, 11.5, BURN))
    return env
  }

  function update(r, time) {
    const e = ignition(r)
    // Compile all three batches on the opening frame, off screen.
    if (!prepared && r.s === START) {
      prepared = true
      for (const b of [sparks, flames, smoke]) {
        b.begin()
        b.put(0, -100, 0, 0.01, 0.01, 0, 0, 0, 0, 0, 0.01)
        b.end()
      }
      return
    }
    const age = e ? time - e.tick / HZ : -1
    if (age < 0) {
      for (const b of [sparks, flames, smoke]) {
        b.begin()
        b.end()
      }
      glow.intensity = flash.intensity = 0
      crate.burn.value = crate.heat.value = 0
      crate.mesh.position.set(FIREWORKS.x, 0, -FIREWORKS.s)
      crate.mesh.rotation.set(0, FIREWORKS.angle, 0)
      update.weight = 0
      return
    }
    const show = fireworksShow(e)
    clock.value = time
    ctx.renderer.getDrawingBufferSize(viewport)
    pixel.value = (2 * Math.tan((ctx.camera.fov * PI) / 360)) / max(1, viewport.y)
    const { fountain, fire } = envelopes(age)
    // Rock the crate over and slide it along the hit.
    const kick = ease(age, 0, 0.22)
    const { lean, heading, slide } = show.tip
    crate.mesh.position.set(
      FIREWORKS.x + sin(heading) * slide * kick,
      0,
      -FIREWORKS.s - cos(heading) * slide * kick,
    )
    crate.mesh.rotation.set(0, 0, 0)
    crate.mesh.rotateOnWorldAxis(axis.set(cos(heading), 0, sin(heading)), -lean * kick)
    crate.mesh.rotateY(FIREWORKS.angle)
    crate.burn.value = ease(age, 0.6, 9)
    crate.heat.value = ease(age, 1, 3) * (1 - ease(age, 11, BURN + 4)) * flick(time, 3)
    const [ox, oy, os] = show.origin
    focus.set(ox, oy + 1.1, -os)
    update.aim.set(show.aim[0], 0, -show.aim[1])

    sparks.begin()
    flames.begin()
    smoke.begin()
    let flashPower = 0,
      pops = 0,
      fx = 0,
      fy = 0,
      fs = 0,
      muzzle = 0
    flashColour.setRGB(0, 0, 0)
    // A 1/30 s exposure turns each spark into a short streak.
    const shutter = 1 / 30
    // Rising comets with their spark trails, then the shell bursts.
    for (let i = 0; i < show.shots.length; i++) {
      const shot = show.shots[i]
      const t = age - shot.at
      if (t < 0) continue
      muzzle += exp(-t * 16) * 1.4
      if (t < shot.fuse) {
        along(shot, t, tmp)
        const [hx, hy, hs] = tmp
        along(shot, max(0, t - shutter), tmp)
        sparks.put(hx, hy, hs, 0.07, hx - tmp[0], hy - tmp[1], hs - tmp[2], 6, 4.6, 2.4, 1)
        // The burning star composition sheds sparks that fall and cool.
        const tail = mobile ? 7 : 16
        for (let k = 1; k <= tail; k++) {
          const shed = t - k * 0.03
          if (shed < 0) break
          along(shot, shed, tmp)
          const since = t - shed
          const h = hash(i * 131 + k * 7.3 + Math.floor(shed * 33))
          const vx = (h - 0.5) * 1.6,
            vs = (hash(h * 91) - 0.5) * 1.6
          const vy = -9.81 * since
          blackbody(1.45 - since * 1.6, rgb)
          sparks.put(
            tmp[0] + vx * since,
            tmp[1] - 4.9 * since * since,
            tmp[2] + vs * since,
            0.018,
            vx * shutter,
            vy * shutter,
            vs * shutter,
            rgb[0],
            rgb[1],
            rgb[2],
            1 - k / (tail + 1),
          )
        }
        // Each knock off a beam or the floor throws a spray of hot fragments.
        for (const at of shot.bounces) {
          const since = t - at
          if (since < 0 || since > 0.4) continue
          along(shot, at, tmp)
          for (let k = 0; k < 14 * budget + 4; k++) {
            const a = hash(i * 17 + k) * PI * 2,
              u = hash(i * 29 + k * 3)
            const sp = 2.2 + 3.6 * u
            const vx = cos(a) * sp,
              vs = sin(a) * sp,
              up = sp * (hash(k + i) - 0.25)
            blackbody(1.5 - since * 2.2, rgb)
            sparks.put(
              tmp[0] + vx * since,
              tmp[1] + up * since - 4.9 * since * since,
              tmp[2] + vs * since,
              0.016,
              vx * shutter,
              (up - 9.81 * since) * shutter,
              vs * shutter,
              rgb[0],
              rgb[1],
              rgb[2],
              1 - since / 0.4,
            )
          }
        }
        continue
      }
      // The shell has burst.
      const b = shot.burst
      const bt = t - shot.fuse
      const life = STAR_LIFE[shot.type] * (shot.skitter ? 0.7 : 1)
      if (bt > life + 0.2) continue
      const base = COLOURS[shot.colour]
      const late = COLOURS[shot.second]
      const power = 1 - ease(bt, 0, life)
      const pop = exp(-bt * 5.5)
      flashPower += pop * 1.6 * shot.size + power * 0.12
      pops += pop
      fx += b.x * pop
      fy += b.y * pop
      fs += b.s * pop
      flashColour.r += (base[0] * 0.5 + 2.4) * pop
      flashColour.g += (base[1] * 0.5 + 2.4) * pop
      flashColour.b += (base[2] * 0.5 + 2.4) * pop
      // The bursting charge: a white-hot ball, wider than the stars.
      if (bt < 0.14) {
        const k = 1 - bt / 0.14
        const size = 0.5 + 9 * bt
        sparks.put(b.x, b.y, b.s, size, 0, 0, 0, 9 * k, 8 * k, 6.5 * k, 1)
      }
      // Light scattered by the smoke around the shell, in its colour.
      const halo = 3.2 * shot.size
      sparks.put(b.x, b.y, b.s, halo, 0, 0, 0, base[0] * 0.06, base[1] * 0.06, base[2] * 0.06, power)
      const stars = Math.round((shot.skitter ? 50 : 120) * budget * shot.size) + 14
      const willow = shot.type === 'willow'
      const drag = willow ? 1.5 : 2.5
      const fall = willow ? 6.5 : 4.2
      // Willow stars burn charcoal and leave long, drooping gold tails.
      const exposure = willow ? 0.16 : shot.type === 'crackle' ? 0.05 : 0.075
      for (let j = 0; j < stars; j++) {
        const h1 = hash(shot.seed + j * 3.1),
          h2 = hash(shot.seed * 0.7 + j * 5.3),
          h3 = hash(shot.seed * 1.3 + j * 7.9)
        let dx, dy, dz
        if (shot.type === 'ring') {
          const a = (j / stars) * PI * 2
          dx = cos(a)
          dy = sin(a) * 0.35
          dz = sin(a) * 0.94
        } else {
          // Fibonacci sphere with a little jitter.
          const y = 1 - (2 * (j + 0.5)) / stars
          const rr = sqrt(1 - y * y)
          const a = j * 2.39996 + h1 * 0.4
          dx = cos(a) * rr
          dy = y
          dz = sin(a) * rr
        }
        const speed = (willow ? 5.4 : 7.6) * shot.size * (0.82 + 0.3 * h2)
        const ownLife = life * (0.75 + 0.35 * h3)
        if (bt > ownLife) continue
        // Linear drag, solved exactly. Positions and velocities at bt.
        const fade = exp(-drag * bt)
        const decay = (1 - fade) / drag
        const sink = fall * (bt / drag - decay / drag)
        const vx = (dx * speed + b.vx) * fade
        const vy = (dy * speed + b.vy) * fade - (fall * (1 - fade)) / drag
        const vz = (dz * speed + b.vs) * fade
        const [x, y, s2] = roomFold(
          b.x + (dx * speed + b.vx) * decay,
          b.y + (dy * speed + b.vy) * decay - sink,
          b.s + (dz * speed + b.vs) * decay,
          folded,
        )
        const dim = 1 - ease(bt, ownLife * 0.55, ownLife)
        const shift = ease(bt, ownLife * 0.35, ownLife * 0.6)
        // Keep the metal-salt hue below the tone curve's white shoulder.
        let r0 = 0.6 * (base[0] + (late[0] - base[0]) * shift)
        let g0 = 0.6 * (base[1] + (late[1] - base[1]) * shift)
        let b0 = 0.6 * (base[2] + (late[2] - base[2]) * shift)
        let alpha = dim
        let width = 0.05 * (0.6 + 0.6 * dim)
        if (willow) {
          blackbody(1.5 - bt * 0.35, rgb)
          ;[r0, g0, b0] = rgb
        }
        // Strobes blink, crackle stars split into tiny white pops.
        if (shot.type === 'strobe' && !reduced) alpha *= hash(j + Math.floor(time * 14)) > 0.45 ? 1.5 : 0.06
        if (shot.type === 'crackle' && bt > ownLife * 0.4) {
          if (hash(j * 3 + Math.floor(time * 40)) > 0.8) {
            r0 = g0 = b0 = 9
            width *= 1.8
          } else alpha *= 0.15
        }
        // White-hot ignition before the colour salts take over.
        const hot = exp(-bt * 22) * 4
        sparks.put(
          x,
          y,
          s2,
          width,
          vx * exposure,
          vy * exposure,
          vz * exposure,
          r0 + hot,
          g0 + hot,
          b0 + hot,
          alpha,
        )
      }
    }
    // The gerb in the middle of the crate sprays gold for four seconds.
    if (fountain > 0) {
      const rate = 260 * budget
      const first = Math.max(0, Math.floor((age - 1) * rate))
      const last = Math.floor(age * rate)
      const tx = sin(show.tip.heading) * sin(show.tip.lean),
        tz = cos(show.tip.heading) * sin(show.tip.lean)
      for (let k = first; k <= last; k++) {
        const born = k / rate
        const t = age - born
        const life = 0.45 + 0.55 * hash(k * 1.7)
        if (t < 0 || t > life) continue
        const a = hash(k * 3.3) * PI * 2
        const spread = 0.34 * hash(k * 5.9)
        const sp = (5 + 3.4 * hash(k * 7.1)) * (0.6 + 0.4 * ease(born, 0, 0.4))
        const ux = (sin(spread) * cos(a) + tx) * sp
        const uy = cos(spread) * sp
        const uz = (sin(spread) * sin(a) + tz) * sp
        const fade = exp(-1.3 * t)
        const decay = (1 - fade) / 1.3
        const [x, y, s2] = roomFold(
          ox + ux * decay,
          oy + 0.1 + uy * decay - 9.81 * (t / 1.3 - decay / 1.3),
          os + uz * decay,
          folded,
        )
        blackbody(1.55 - 0.75 * (t / life), rgb)
        // Iron filings branch into little stars near the end of their life.
        const branch = hash(k * 9.1) > 0.86 && t > life * 0.6 ? 2.6 : 1
        sparks.put(
          x,
          y,
          s2,
          0.016 * branch,
          ux * fade * shutter,
          (uy * fade - 9.81 * decay) * shutter,
          uz * fade * shutter,
          rgb[0] * branch,
          rgb[1] * branch,
          rgb[2] * branch,
          (1 - t / life) * fountain,
        )
      }
      // The white core at the nozzle.
      sparks.put(
        ox,
        oy + 0.1,
        os,
        0.28,
        0,
        0,
        0,
        6 * fountain,
        4.8 * fountain,
        2.6 * fountain,
        flick(time, 1),
      )
    }
    // The cardboard and the pine catch. Flames lick up from the crate.
    if (fire > 0.01) {
      const rate = 52
      const first = Math.max(0, Math.floor((age - 0.9) * rate))
      const last = Math.floor(age * rate)
      for (let k = first; k <= last; k++) {
        const t = age - k / rate
        const life = 0.55 + 0.3 * hash(k * 2.3)
        if (t < 0 || t > life) continue
        const u = t / life
        const x = ox + (hash(k * 4.1) - 0.5) * FIREWORKS.w * 0.75 + 0.05 * sin(time * 9 + k)
        const s2 = os + (hash(k * 6.7) - 0.5) * FIREWORKS.d * 0.75
        const y = oy - 0.15 + t * (1 + 0.7 * hash(k * 8.3))
        const size = (0.14 + 0.32 * u) * (0.45 + 0.65 * fire)
        const alpha = fire * (1 - u) * min(1, u * 7)
        flames.put(
          x,
          y,
          s2,
          size,
          size * 1.7,
          (hash(k) - 0.5) * 0.35,
          hash(k * 9.7),
          1.32 - 0.5 * u,
          0.55,
          0,
          alpha,
        )
      }
    }
    // Lamps. Muzzle flashes and the gerb at the crate, shells in the air.
    const reduce = reduced ? 0.3 : 1
    glow.color.setRGB(1, 0.58 + 0.17 * fountain, 0.22 + 0.18 * fountain)
    glow.position.set(ox, oy + 0.6, -os)
    glow.intensity = (fountain * 38 + fire * 18 + min(2, muzzle) * 30 * reduce) * flick(time, 7)
    if (flashPower > 0.001) {
      const total = flashColour.r + flashColour.g + flashColour.b || 1
      flash.color.copy(flashColour.multiplyScalar(3 / total))
      if (pops > 1e-4) flash.position.set(fx / pops, fy / pops - 0.2, -fs / pops)
      flash.intensity = 210 * flashPower * reduce
    } else flash.intensity = 0
    if (mobile) {
      glow.intensity += flash.intensity * 0.6
      if (flash.intensity > glow.intensity * 0.5) glow.position.lerp(flash.position, 0.5)
    }

    // Smoke. Each launch and shell leaves a puff; the burning crate a column.
    puffCount = 0
    for (let i = 0; i < show.shots.length; i++) {
      const shot = show.shots[i]
      const t = age - shot.at
      if (t < 0) continue
      puff(ox, oy + 0.2, os, t, 0.22, 1.1, 0.34, i * 3.1, 0.4)
      const bt = t - shot.fuse
      if (bt < 0) continue
      const b = shot.burst
      for (let k = 0; k < (mobile ? 1 : 3); k++) {
        const h = hash(shot.seed + k * 11)
        puff(
          b.x + (h - 0.5) * 0.9,
          b.y - 0.2,
          b.s + (hash(h * 7) - 0.5) * 0.9,
          bt,
          0.5,
          2 + h,
          0.28,
          shot.seed + k,
          0.1,
        )
      }
    }
    const column = Math.min(age, 12.5)
    const every = mobile ? 0.36 : 0.18
    for (let born = 0.1; born < column; born += every) {
      const t = age - born
      const { fountain: rising, fire: burning } = envelopes(born)
      const strength = max(rising, burning * 0.85)
      if (strength < 0.05) continue
      const h = hash(born * 13.7)
      puff(
        ox + (h - 0.5) * 0.3,
        oy + 0.3,
        os + (hash(h * 5) - 0.5) * 0.3,
        t,
        0.18,
        1.6 + h,
        0.42 * strength,
        born * 7.7,
        0.6,
      )
    }
    for (let p = 0; p < puffCount * 9; p += 9) {
      const x0 = puffs[p],
        y0 = puffs[p + 1],
        s0 = puffs[p + 2],
        t = puffs[p + 3],
        r0 = puffs[p + 4],
        r1 = puffs[p + 5],
        opacity = puffs[p + 6],
        seedValue = puffs[p + 7],
        rise = puffs[p + 8]
      const life = 10 + 5 * hash(seedValue)
      if (t > life) continue
      const radius = r0 + (r1 - r0) * (1 - exp(-t * 0.55))
      // Rise, then spread out under the ceiling as the warm layer forms.
      let y = y0 + rise * t * (1 + 0.3 * hash(seedValue * 3))
      const cap = CEILING - 0.3 - radius * 0.45
      const pooled = max(0, y - cap)
      y = min(y, cap)
      const drift = 0.22 * t + 0.4 * pooled
      const a = hash(seedValue * 5.1) * PI * 2
      const x = x0 + cos(a) * drift
      const s2 = s0 + sin(a) * drift
      const alpha = opacity * ease(t, 0, 0.35) * (1 - ease(t, life * 0.45, life))
      if (alpha < 0.004) continue
      // Light the smoke on the CPU: the dim room, the crate fire and the
      // shells. Thick soot near the fire absorbs more than it scatters.
      const dx = x - ox,
        dy = y - oy,
        ds = s2 - os
      const near = 1 / (1 + (dx * dx + dy * dy + ds * ds) * 0.6)
      let lr = 0.05 + near * glow.intensity * 0.011
      let lg = 0.043 + near * glow.intensity * 0.0062
      let lb = 0.04 + near * glow.intensity * 0.0026
      if (flash.intensity > 0) {
        const fx2 = x - flash.position.x,
          fy2 = y - flash.position.y,
          fz2 = -s2 - flash.position.z
        const k = (flash.intensity * 0.0035) / (1 + (fx2 * fx2 + fy2 * fy2 + fz2 * fz2) * 0.22)
        lr += flash.color.r * k
        lg += flash.color.g * k
        lb += flash.color.b * k
      }
      smoke.put(
        x,
        y,
        s2,
        radius * 2,
        radius * 2,
        seedValue + t * 0.08,
        hash(seedValue * 2.7),
        lr,
        lg,
        lb,
        alpha,
      )
    }
    sparks.end()
    flames.end()
    smoke.end()
    // Pull the lens back to the barrage while the shells are flying.
    update.weight = ease(age, 0.25, 1.1) * (1 - ease(age, HOLD + 1, HOLD + 3))
  }
  update.weight = 0
  update.focus = focus
  update.aim = new T.Vector3(0, 0, 1)
  return update
}
