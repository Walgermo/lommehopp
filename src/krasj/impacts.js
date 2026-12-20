import * as T from 'three/webgpu'
import {
  Fn, attribute, cameraProjectionMatrix, clamp, dot, float, max as tslMax, mix, modelViewMatrix,
  smoothstep, varying, vec2, vec3, vec4, viewportSize,
} from 'three/tsl'
import { billboardGeometry, billboardVertex, particleCenter, particleUV } from '../gpu/billboards.js'
import { HOUSES, OBJECTS, creek, slope, crossSlope } from './layout.js'
import { HZ, groundHeight } from './physics.js'

const { min, max, abs, sin, cos } = Math
const saturate = (t) => min(1, max(0, t))
const timber = [0x7e3c21, 0xffbd6f, 0xb46a31, 0xeba35e]
const pigments = {
  glass: [0xc0f7ff, 0x599aca, 0xf5ffff, 0x7ed5eb],
  table: [0xf8fbff, 0x175aa2, 0xd29b60, 0xebf6ff],
  cake: [0xfff1cb, 0xe63942, 0xffb07f, 0xfff9e9],
  bell: [0xffcb27, 0xf63724, 0xfff7cc, 0xf39520],
  snowman: [0xe9f5ff, 0xffffff, 0xccdeff, 0xf8fcff],
  sled: [0xe83d24, 0x9b3924, 0xdcd6b5, 0xfda148],
  fish: [0xecffff, 0x46a2a7, 0xbedaff, 0x397e96],
  cart: [0xffb229, 0xdddff5, 0xff7f17, 0x912812],
  rack: [0x174868, 0xffd536, 0xd22518, 0x77bac3],
}

// The first few ski lengths of a ski path can shed snow dragged in through a
// doorway. After that, no new powder is produced on timber or rugs.
function carriedSnow(p) {
  if (p.s >= 338 && p.s < 365 && p.x >= 7 && p.x <= 16)
    return max(0, 1 - (p.s - 338) * 0.35)
  for (const h of HOUSES) {
    const inside = p.s - h.s
    if (inside >= 0 && inside < h.d && abs(p.x - h.x) < h.w * 0.5) return max(0, 1 - inside * 0.26)
  }
  return 1
}

// The middle of the single ski compresses the snow. A raised white lip and
// narrower blue grooves catch the eye on either edge. Break the strip in air.
function skiPrint(scene, evening) {
  const widths = [-1.35, -1.04, -0.88, 0, 0.88, 1.04, 1.35]
  const shades = [0, 1, 0.1, 0.48, 0.1, 1, 0]
  const count = 151 * widths.length
  const geometry = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage)
  const color = new T.BufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage)
  const indices = new T.BufferAttribute(new Uint16Array(count * 6), 1).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('color', color)
  geometry.setIndex(indices)
  const material = new T.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'skiPrint'
  mesh.frustumCulled = false
  scene.add(mesh)
  const tints = shades.map(k => new T.Color(evening ? 0x061328 : 0x406793)
    .lerp(new T.Color(evening ? 0x899cb8 : 0xffffff), k))
  return (trail, time) => {
    let n = 0, k = 0, connected = false
    for (let i = max(0, trail.length - 151); i < trail.length; i++) {
      const p = trail[i]
      const age = time - p.tick / HZ
      if (p.air > 0.01 || age < 0 || age >= 1.2) {
        connected = false
        continue
      }
      // A short pressure line on ice fades into a narrow score. The
      // imprint stops at the timber threshold once the loose snow is gone.
      const ice = creek(p.s, p.x)
      const snow = carriedSnow(p)
      if (snow === 0) {
        connected = false
        continue
      }
      const edge = !connected || trail[i + 1]?.air > 0.01
      const opacity = edge ? 0 : saturate((1.2 - age) * 2) * snow * (0.55 + 0.2 * ice)
      const width = (0.145 + 0.055 * abs(p.lean)) * (1 - ice * 0.52)
      for (let j = 0; j < widths.length; j++) {
        const tint = tints[j]
        const dx = width * widths[j]
        pos.setXYZ(n, p.x + dx, p.y + 0.024 + p.bank * dx, -p.s)
        color.setXYZW(n, tint.r, tint.g, tint.b, j && j < 6 ? opacity : 0)
        if (connected && j) {
          const prev = n - widths.length
          indices.setXYZ(k, prev - 1, prev, n)
          indices.setXYZ(k + 3, prev - 1, n, n - 1)
          k += 6
        }
        n++
      }
      connected = true
    }
    geometry.setDrawRange(0, k)
    mesh.visible = !!k
    if (k) pos.needsUpdate = color.needsUpdate = indices.needsUpdate = true
  }
}

// Powder and short specular flares share a single batch. Attenuate near the
// lens, including in slow-motion cuts where the camera can enter the spray.
function dust(scene, capacity, evening) {
  const buffer = () => new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  const center = buffer(), params = buffer()
  const geo = billboardGeometry({ particleCenter: center, dust: params })
  const data = attribute('dust', 'vec3')
  const tint = varying(vec2(), 'dustTint')
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.vertexNode = Fn(() => {
    const depth = modelViewMatrix.mul(vec4(particleCenter, 1)).z.negate()
    const pixels = data.x.mul(viewportSize.y).mul(cameraProjectionMatrix[1].y).div(tslMax(0.1, depth).mul(2))
    tint.assign(vec2(data.y.mul(smoothstep(0.9, 2.2, depth)), data.z))
    return billboardVertex(particleCenter, clamp(pixels, 1, 155))
  })()
  mat.fragmentNode = Fn(() => {
    const p = particleUV().mul(2).sub(1)
    const falloff = tslMax(0, float(1).sub(dot(p, p)))
    const star = float(1).sub(smoothstep(0, 0.056, p.x.mul(p.y).abs()))
    const powder = evening ? vec3(0.52, 0.7, 0.94) : vec3(0.94, 0.975, 1)
    return vec4(mix(powder, vec3(1), tint.y), tint.x.mul(falloff).mul(mix(falloff, star, tint.y)))
  })()
  const mesh = new T.Mesh(geo, mat)
  mesh.name = 'powderAndGlints'
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  scene.add(mesh)
  return {
    reset() { geo.instanceCount = 0 },
    puff(x, y, s, size, opacity, glint = 0) {
      if (geo.instanceCount === capacity) return
      center.setXYZ(geo.instanceCount, x, y, -s)
      params.setXYZ(geo.instanceCount++, size, opacity, glint)
    },
    flush() {
      mesh.visible = geo.instanceCount > 0
      if (mesh.visible) center.needsUpdate = params.needsUpdate = true
    },
  }
}

export function impacts(scene, { mobile, tier, evening, reduced }) {
  const low = mobile || tier === 0
  const print = skiPrint(scene, evening)
  const haze = dust(scene, low ? 76 : 172, evening)
  const temp = new T.Object3D()
  const paint = new T.Color()
  const flakes = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshLambertNodeMaterial({
    emissive: evening ? 0x1c2639 : 0x475466,
  }), low ? 128 : 320)
  // A clipped triangular prism reads edge-on as a splinter and face-on as
  // a broken pane. The chips turn independently of the large model pieces.
  const wedge = new T.BoxGeometry()
  const pos = wedge.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    pos.setY(i, x > 0 ? 0.25 + pos.getY(i) * 0.12 : pos.getY(i))
  }
  wedge.computeVertexNormals()
  const chips = new T.InstancedMesh(wedge, new T.MeshPhongNodeMaterial({
    shininess: 50, specular: 0x858989, emissive: evening ? 0x100e0c : 0x000000,
  }), low ? 100 : 256)
  flakes.name = 'iceCrystals'
  chips.name = 'splinters'
  for (const pool of [chips, flakes]) {
    pool.frustumCulled = false
    pool.instanceMatrix.setUsage(T.DynamicDrawUsage)
    pool.setColorAt(0, paint)
    pool.instanceColor.setUsage(T.DynamicDrawUsage)
    scene.add(pool)
  }
  // Same spray at 30 Hz and 120 Hz, including seeking backwards through
  // contact. No renderer time or random stream enters the trajectories.
  let seed = 19872
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const samples = Array.from({ length: 512 }, () => ({
    a: random(), b: random(), c: random(), d: random(), angle: random() * 6.283,
  }))

  const lens = new T.Vector3()
  function piece(pool, x, y, s, angle, spin, w, h, d, color, bank = angle) {
    if (pool.count === pool.instanceMatrix.count) return
    temp.position.set(x, y, -s)
    // The chase camera passes through clumps shed by each roof. Shrink
    // nearby chips before upload so a single flake can't fill the view.
    const distanceSq = temp.position.distanceToSquared(lens)
    if (distanceSq < 1.69) return
    const scale = min(1, (distanceSq - 1.69) / 9.2)
    temp.rotation.set(angle + spin, spin * 0.71, bank - spin * 0.81)
    temp.scale.set(w * scale, h * scale, d * scale)
    temp.updateMatrix()
    pool.setMatrixAt(pool.count, temp.matrix)
    pool.setColorAt(pool.count++, paint.setHex(color))
  }

  // The lintel over the door sheds a pane-width of snow. Let the jolt
  // travel out from the strike and keep the falling clumps off the sightline.
  const storefront = OBJECTS.map(o => o.kind === 'glass' &&
    HOUSES.find(h => h.s === o.s && abs(o.x - h.x) < h.w / 2))
  function shedSnow(o, age) {
    const house = storefront[o.id]
    if (!house || age > 0.84) return
    const count = low ? 14 : 34
    for (let i = 0; i < count; i++) {
      const { a, b, c, d, angle } = samples[(o.id * 17 + i) & 511]
      const dx = o.w * (a - 0.5)
      const t = age - abs(dx) * 0.034 - b * 0.021
      if (t < 0 || abs(o.x + dx - house.x) > house.w / 2 - 0.33) continue
      const x = o.x + dx * (1 + t * (0.5 + c))
      const s = o.s - 0.6 - t * (1.9 + 2.4 * d)
      const y = o.base + 4.25 - t * (1.2 + 3 * b + 9 * t)
      const fade = saturate((y - o.base - 0.6) * 0.55)
      if (!fade) continue
      const size = (0.045 + 0.16 * c * c) * fade
      piece(flakes, x, y, s, angle, t * 8, size * 1.6, size, size, 0xeaf5ff)
      if (i % 2 === 0) haze.puff(x, y + t, s, 0.38 + t * 2.6, 0.4 * fade)
    }
  }

  function burst(event, age, quiet) {
    const o = OBJECTS[event.id]
    const colors = pigments[o.kind] ?? timber
    const glass = o.kind === 'glass'
    const fish = o.kind === 'fish'
    const snow = o.kind === 'snowman' || o.kind === 'cake' || fish
    const timberFall = o.kind === 'log' || o.kind === 'support'
    const bell = o.kind === 'bell'
    const count = (bell ? 90 : glass ? 46 : snow ? 42 : 30) * (quiet ? 0.21 : low ? 0.5 : 1)
    const energy = (0.76 + 0.44 * saturate(event.v / 24)) * (event.secondary ? 0.82 : 1)
    if (glass && !quiet) shedSnow(o, age)
    const groundSlope = slope(o.s, o.x)
    const bank = crossSlope(o.s, o.x)
    const graze = event.reaction === 'graze'
    const deflect = event.vx * 0.28 - event.side * (graze ? 5 : 1.3)
    for (let i = 0; i < count; i++) {
      const { a, b, c, d, angle } = samples[(event.id * 53 + i) & 511]
      const t = age - (i % 3 ? a * 0.04 : 0)
      const life = bell ? 1.54 : 0.75 + 0.52 * d
      if (t < 0 || t >= life) continue
      const spread = energy * (2.4 + 6 * d)
      const along = event.v * (0.1 + 0.48 * b) + spread * cos(angle)
      const side = deflect + spread * sin(angle)
      const x = o.x + o.w * (b - 0.5) + side * t
      const s = o.s + along * t
      const lift = energy * (bell ? 5 + 8 * c : graze ? 0.5 + 3 * c : 0.2 + 8.4 * c)
      const y = o.base + o.h * (0.1 + 0.82 * a) + (groundSlope * along + bank * side + lift - 10 * t) * t
      const fade = saturate((life - t) * 4)
      const floor = groundHeight(s, x)
      if (y < floor) continue
      const size = (0.07 + 0.25 * b * b) * fade
      if (event.charged && i % 5 === 1) {
        piece(chips, x, y, s, angle, t * 18, size * 1.6, size * 0.6, size * 0.18, 0xffbc18)
      } else if (snow) {
        const r = size * 0.41
        piece(flakes, x, y, s, angle, t * 15, r, r, r * 1.27, colors[i % 4])
      } else {
        const width = glass ? 0.83 : bell ? 0.55 : timberFall ? 0.13 : 0.24
        piece(chips, x, y, s, angle, (9 + 15 * a) * t, size * (timberFall ? 2.1 : 1.4), size * width, size * 0.12, colors[i % 4])
      }
      if (quiet) continue
      if (i % 3 === 0 && t < 0.52) {
        const opacity = (1 - t / 0.52) * (snow ? 0.41 : glass ? 0.12 : 0.22)
        haze.puff(x, y, s, 0.22 + 2.25 * t, opacity)
      }
      if ((glass || bell || fish) && i % 2 === 0) {
        const sparkle = max(0, cos(21 * t + angle)) ** 6 * fade
        if (sparkle > 0.1) haze.puff(x, y, s - 0.08, 0.3 + 0.36 * sparkle, sparkle, 1)
      }
    }
  }

  function spray(trail, time, quiet, kickAt) {
    const perTick = quiet ? 1 : low ? 2 : 4
    for (let i = trail.length - 1; i >= 0; i--) {
      const p = trail[i]
      const t = time - p.tick / HZ
      if (t >= 0.64) break
      if (t < 0) continue
      // A kick is a .55-second scoring window, including mid-tumble.
      // Follow the recorded line so its warm twin tails bend with a carve.
      const boost = (p.tick - kickAt) / HZ
      if (!quiet && boost >= 0 && boost < 0.55 && t < 0.17 && !(p.tick % 2)) {
        const heat = (1 - t / 0.17) * saturate((0.55 - boost) * 7)
        const side = p.tick % 4 ? 1 : -1
        const x = p.x + side * (0.28 + t * 3.4)
        const y = p.y + 0.48 + sin(60 * boost) * 0.18 + t
        const s = p.s + p.v * t * 0.24
        piece(chips, x, y, s, p.grade, 0, 0.045 * heat, 0.042 * heat, 0.6 * heat, 0xffb219, 0)
        haze.puff(x, y, s, 0.26, heat, 1)
      }
      if (p.air > 0.01) continue
      const landing = i > 0 && trail[i - 1].air > 0
      const n = landing ? perTick * 15 : perTick
      const fade = 1 - t / (landing ? 0.64 : 0.38)
      if (fade <= 0) continue
      const snow = carriedSnow(p)
      if (!snow) continue
      const ice = creek(p.s, p.x)
      for (let j = 0; j < n; j++) {
        const side = (j + p.tick) % 2 ? 1 : -1
        const { a, b, c, d, angle } = samples[(p.tick * 17 + j) & 511]
        const force = (landing ? 1.2 : 0.22 + saturate(p.v / 35) * 0.28 + max(0, -side * p.lean) * 0.59) * (1 - 0.58 * ice)
        const along = (0.09 + a * 0.26) * p.v
        const x = p.x + side * (0.14 + t * force * (1.3 + 4.7 * b))
        const tail = landing ? 0 : 0.25 + d * 0.3
        const s = p.s + t * along - tail
        const rise = t * ((0.9 + 4.5 * c * c) * force - 8 * t)
        if (rise < -0.036) continue
        const y = p.y + 0.036 + p.grade * (s - p.s) + p.bank * (x - p.x) + rise
        if (y < groundHeight(s, x)) continue
        const size = snow * fade * (0.012 + 0.05 * d * force)
        piece(flakes, x, y, s, angle, t * 9, size, size, size * 1.4, 0xebf6ff)
        if ((j + p.tick) % 3 === 0) {
          // Hard ice throws a short streak of bright crystals in place
          // of the wider cloud of snow. Preserve the same instance caps.
          const flash = quiet ? 0 : ice * saturate(1 - 8 * t)
          haze.puff(x, y, s, 0.15 + 1.3 * t, (0.38 * force + flash * 0.49) * fade * snow, flash)
        }
      }
    }
  }

  const pools = [chips, flakes]
  return (r, time, camera) => {
    lens.copy(camera.position)
    chips.count = flakes.count = 0
    haze.reset()
    const quiet = reduced.matches
    print(r.trail, time)
    for (let i = r.events.length - 1; i >= 0; i--) {
      const event = r.events[i]
      const age = time - event.tick / HZ
      if (age >= 1.54) break
      if (age >= 0) burst(event, age, quiet)
    }
    spray(r.trail, time, quiet, r.kickAt)
    haze.flush()
    for (const mesh of pools) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true
    }
  }
}
