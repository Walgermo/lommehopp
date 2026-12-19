import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  varying,
  positionLocal,
  modelViewMatrix,
  max,
  sin,
  cos,
  length,
  smoothstep,
  fwidth,
  clamp,
  pow,
  vertexColor,
  select,
  and,
} from 'three/tsl'
import { billboardGeometry, billboardVertex, particleCenter, particleUV } from '../gpu/billboards.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { rng } from '../alpine.js'
import { valueNoise, valueNoiseD } from '../gpu/noise.js'

// Optional scenery only. All colliders and race signage work without this download.
export const kit = {}
export const hikers = {}
const loader = new GLTFLoader()
async function loadParts(path, parts) {
  try {
    const { scene } = await loader.loadAsync(path)
    for (const mesh of scene.children) parts[mesh.name] = mesh.geometry
  } catch (error) {
    console.warn('Fjordrush scenery unavailable', path, error)
  }
}
export const sceneryReady = Promise.all([loadParts('/fjordrush.glb', kit), loadParts('/hikers.glb', hikers)])

// Snow is clumped at three scales. The large banks belong to the support
// surface, these broken edges sit on the banks, and grains are shaded per pixel.
function shovel(random) {
  const geo = new T.IcosahedronGeometry(1, 1)
  const p = geo.attributes.position
  const tint = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  const phase = random() * 6
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const k = 1 + 0.11 * Math.sin(8 * x + 4 * z + phase) + 0.094 * Math.cos(y * 7 - 5 * z)
    p.setXYZ(i, x * k, y * k, z * k)
    const c = 0.64 + 0.34 * Math.max(0, y)
    tint.setXYZ(i, c, c + 0.02, Math.min(1, c + 0.11))
  }
  geo.setAttribute('color', tint)
  return geo
}

function powder() {
  // colorNode already samples vertexColor(); avoid NodeMaterial's extra multiply.
  const mat = new T.MeshLambertNodeMaterial()
  const drift = varying(vec3(), 'powderDrift')
  mat.positionNode = Fn(() => {
    // gap: instance world position — approximate with local
    drift.assign(positionLocal)
    return positionLocal
  })()
  mat.colorNode = Fn(() => {
    const uv = drift.xz.add(drift.y.mul(vec2(0.41, -0.49)))
    const nearGrain = float(1).sub(smoothstep(0.015, 0.09, length(fwidth(uv))))
    const lumps = valueNoiseD(uv.mul(6))
    const rot = vec2(uv.x.mul(0.8).add(uv.y.mul(0.6)), uv.x.mul(-0.6).add(uv.y.mul(0.8)))
    const grain = valueNoise(rot.mul(26))
    return vertexColor().rgb.mul(
      float(0.72).add(float(0.27).mul(lumps.x)).add(nearGrain.mul(0.44).mul(grain.sub(0.5))),
    )
  })()
  return mat
}

export function banks(course, { add, breakable, materials, sightline, mobile, elevation, fine, boulder, boards, pole }) {
  const random = rng(course.seed + 405),
    grains = rng(course.seed + 406)
  const clump = shovel(random),
    frost = powder()
  sightline(frost)
  materials.set(clump, frost)
  const cap = clump.clone()
  materials.set(cap, frost)
  fine.add(clump)
  const foliage = new T.MeshLambertNodeMaterial({ vertexColors: true })
  sightline(foliage)
  // Each world disposes its own copy on course changes.
  const cone = kit.Kongle?.clone(),
    branch = kit.Granbar?.clone(),
    hut = kit.Naust?.clone(),
    cabin = kit.Hytte?.clone()
  for (const g of [cone, branch])
    if (g) {
      fine.add(g)
      materials.set(g, foliage)
    }
  if (hut && cabin) {
    const wood = new T.MeshLambertNodeMaterial({ vertexColors: true })
    wood.emissiveNode = Fn(() => {
      const c = vertexColor()
      return select(and(c.r.greaterThan(0.93), c.b.lessThan(0.15)), vec3(1.7, 0.64, 0.13), vec3(0))
    })()
    materials.set(hut, wood)
    materials.set(cabin, wood)
    // Keep solid scenery beyond the playable ridgeline. Boathouses stand
    // on timber piers in the shallows, outside every run-out and ice floe.
    for (const [x, s, size, yaw] of [
      [-91, 158, 8, 0.73],
      [87, 426, 6.2, -0.68],
      [-85, 724, 6, 0.71],
      [-82, 1110, 4.6, 1.21],
      [-68, 1136, 3.4, 0.93],
      [95, 1114, 3.6, -1.36],
    ]) {
      const jetty = s > course.length
      add(
        jetty ? hut : cabin,
        0xffffff,
        x,
        jetty ? 2.4 : elevation(x, s) - size * 1.53,
        s,
        size,
        size,
        size,
        0,
        yaw,
      )
      if (!jetty) continue
      const side = Math.sign(x)
      // Snow-capped skerries run back to shore behind the sheds.
      for (let j = 0; j < 10; j++) {
        const u = x + side * (21 + Math.sin(j * 1.66) * 4)
        const z = s + 12 - j * 10
        const h = 5 + 2 * Math.cos(j * 1.8)
        add(boulder, 0xffffff, u, 0, z, 19, h, 14, 0, j)
        add(cap, 0xffffff, u, h * 0.76, z, 16, h * 0.47, 11)
      }
      add(boards, 0x7b503b, x, 1.93, s, size * 6, 0.76, size * 7)
      for (const dir of [-1, 1])
        for (let k = -3; k <= 3; k++) {
          const u = x + dir * size * 2.85,
            z = s + k * size
          add(pole, 0x583521, u, 0.55, z, 0.82, 5.1, 0.82)
          add(pole, 0xeeeeff, u, 3.11, z, 0.92, 0.18, 0.92)
        }
    }
  }
  function litter(g,color,x,y,s,size,...rest) {
    const isCone = g === cone
    const part=breakable(x,s,(isCone ? .39 : .57)*size,(isCone ? 1.11 : .52)*size)
    part(add(g,color,x,y,s,size,...rest))
  }
  function heap(x, s, w, h, d) {
    const pitch = Math.atan(course.height(x, s + 0.5) - course.height(x, s - 0.5))
    const roll = Math.atan(course.height(x + 0.5, s) - course.height(x - 0.5, s)) * Math.cos(pitch)
    add(clump, 0xffffff, x, course.height(x, s) - h * 0.21, s, w, h, d, pitch, 0, roll)
  }
  for (const side of [-1, 1]) {
    for (let s = 27; s < 1009; s += 1.7 + random() * 2.05) {
      if (
        course.sections.some(
          (o) => o.kind !== 'gate' && Math.abs(o.s - s) < 4 && (o.kind === 'buoys' || o.side === side),
        )
      )
        continue
      const line = course.line(s)
      const edge = 8.2 + 1.1 * Math.sin(s * 0.18 + side) + 1.4 * random()
      const x = line + side * edge
      const density = 0.5 + 0.5 * Math.cos(0.058 * s + side)
      if (density < 0.12 && random() < 0.7) continue
      const size = (0.54 + random() * 0.64) * (0.62 + density * 0.53)
      // Leave the picnic and the hand-placed foreground group unobstructed.
      // Consume the same random samples so this edit stays local to this bend.
      const picnic = s > 56 && s < 73
      const gate = course.sections.some((o) => o.kind === 'gate' && Math.abs(s - o.s) < 4)
      const crossing = course.crossing(side, s) ||
        (side === course.picnic.side && Math.abs(s - course.picnic.s - 4) < 13)
      const clear = picnic || gate || crossing
      // Skiable ridges live in course.height. Only small grains sit above them.
      for (let i = 0; i < (mobile ? 3 : 7); i++) {
        const r = size * (0.14 + grains() * 0.52)
        const u = x - side * (0.45 + grains() * 1.45) * size
        const z = s + grains() * 3 - 1.5
        if (!crossing && (!clear || i < 2)) heap(u, z, r, Math.min(.108, r * .49), r * 1.32)
      }
      if (!cone || !branch || random() > 0.34) continue
      const u = x + side * 0.85
      const scale = 0.96 + random() * 1.34
      const g = random() > 0.53 ? cone : branch
      const yaw = random() * 6
      if (clear) continue
      litter(
        g,
        0xffffff,
        u,
        course.height(u, s) - 0.08,
        s,
        scale,
        scale,
        scale,
        0.24,
        yaw,
        side * (g === cone ? 0.34 : 0.81),
      )
    }
  }
  if (cone && branch)
    for (const [s, offset, size] of [
      [59, -7.9, 2.7],
      [63, -8.7, 1.9],
      [66, -9.4, 1.32],
      [168, 8.8, 2.4],
      [313, -8.8, 2.3],
      [682, -7.7, 2.2],
      [689, -10.3, 1.55],
      [1027, 8.2, 1.7],
    ]) {
      const x = course.line(s) + offset
      litter(
        cone,
        0xffffff,
        x,
        course.height(x, s) - 0.07,
        s,
        size,
        size,
        size,
        0.08,
        0,
        Math.sign(offset) * 0.21,
      )
      const u = x + Math.sign(offset) * 1.4
      litter(
        branch,
        0xffffff,
        u,
        course.height(u, s + 1) - 0.15,
        s + 1,
        size,
        size,
        size,
        0.23,
        0.46,
        Math.sign(offset) * 1.02,
      )
    }
}

// Sunlit crystals just above the cut edges. No emitter state to reset when
// seeking a replay or drawing the second camera at a different part of the hill.
export function spindrift(root, course, mobile) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const random = rng(course.seed + 82)
  const count = mobile ? 2200 : 4400
  const pos = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const s = (course.length * i) / count
    const x = course.line(s) + (i % 2 ? 1 : -1) * (3 + random() * 11)
    pos.set([x, course.height(x, s) + 0.58 + random() ** 2 * 5, -s], i * 3)
  }
  // Only upload the visible interval. Instanced draws always start at zero.
  const windowSize = Math.ceil((101 * count) / course.length)
  const centers = new T.InstancedBufferAttribute(new Float32Array(windowSize * 3), 3).setUsage(T.DynamicDrawUsage)
  const geo = billboardGeometry({ particleCenter: centers })
  const clock = uniform(0)
  const alphaV = varying(float(), 'driftAlpha')
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.fog = false
  mat.vertexNode = Fn(() => {
    const phase = particleCenter.z.mul(8.26)
    const t = clock.add(phase)
    const p = particleCenter.add(float(0.28).mul(vec3(sin(t), cos(t.mul(1.7)), sin(phase.sub(t.mul(0.61))))))
    const view = modelViewMatrix.mul(vec4(p, 1))
    const z = view.z.negate()
    const light = float(0.5).add(float(0.5).mul(sin(phase.mul(7).add(clock.mul(2.1)))))
    alphaV.assign(
      float(0.18)
        .add(float(0.62).mul(pow(light, 4)))
        .mul(smoothstep(2, 7, z))
        .mul(float(1).sub(smoothstep(13, 38, z))),
    )
    const diameter = clamp(float(22).add(float(16).mul(light)).div(max(1, z)), 1, 6)
    return billboardVertex(p, diameter)
  })()
  mat.fragmentNode = Fn(() => {
    const fade = float(1).sub(smoothstep(0.08, 0.5, length(particleUV().sub(0.5))))
    return vec4(1, 0.94, 0.81, alphaV.mul(fade))
  })()
  const drift = new T.Mesh(geo, mat)
  drift.frustumCulled = false
  root.add(drift)
  let previous = -1
  return (s, time) => {
    clock.value = time
    const start = Math.max(0, Math.floor(((s - 42) * count) / course.length))
    if (start === previous) return
    previous = start
    geo.instanceCount = Math.max(0, Math.min(windowSize, count - start))
    drift.visible = geo.instanceCount > 0
    if (drift.visible) {
      centers.array.set(pos.subarray(3 * start, 3 * (start + geo.instanceCount)))
      centers.needsUpdate = true
    }
  }
}
