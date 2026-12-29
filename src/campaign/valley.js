// Air and sea share the same mountains, daylight and spruce needles as the ski runs.
import * as T from 'three/webgpu'
import { calderaFinish } from '../gpu/caldera.js'
import { makeSky } from '../sky.js'
import { skyPreset } from '../graphics.js'
import { horizon, rng } from '../alpine.js'
import { spruceCrown } from '../forest.js'
import { altitude } from './crossings.js'

const { sin, cos, abs, max, min } = Math
const { smoothstep } = T.MathUtils

export function daylight(renderer, scene, camera, r) {
  if (r.kite) camera.layers.enableAll()
  const dawn = r.kite && r.section === 1
  const preset = skyPreset(dawn ? 'morgen' : 'sol')
  const direction = new T.Vector3(-0.62, dawn ? 0.52 : 0.69, -0.57)
  const { uniforms } = makeSky(renderer, { preset, direction })
  const dome = horizon(scene, true, uniforms, true)
  uniforms.toySky.capture()
  scene.fog = new T.FogExp2(dawn ? 0xd1cce1 : preset.haze, r.kite ? 0.0068 : 0.008)
  const sun = new T.DirectionalLight(preset.light, preset.power * (dawn ? 0.63 : 0.77))
  renderer.shadowMap.enabled = true
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(innerWidth < 760 ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 200 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.035
  sun.shadow.bias = -0.0003
  scene.add(sun, sun.target, new T.HemisphereLight(preset.ambient, preset.bounce, preset.fill + 0.28))
  function follow(time) {
    dome.position.copy(camera.position)
    dome.userData.seconds.value = time
    sun.target.position.copy(camera.position)
    sun.target.position.z -= 34
    sun.target.position.y -= 14
    sun.position.copy(sun.target.position).addScaledVector(uniforms.daylight.value, 96)
  }
  return { uniforms, follow, horizon: dome, sun }
}

// Soft, lit banks with a scalloped upper edge and a diffuse lower shelf.
// Each atlas patch gets a different profile. No cloud sits inside the hoops.
function cloudMap(random) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 192
  const ctx = canvas.getContext('2d')
  for (let i = 0; i < 340; i++) {
    const x = random() * 2 - 1
    const weight = 1 - x * x
    const radius = (8 + random() * 46) * (0.4 + weight * 0.6)
    const y = 121 - weight * (24 + 21 * sin(x * 8) + 13 * cos(x * 17)) + random() * 52 - 27
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
    const tone = y < 98 ? '255,246,231' : '194,206,235'
    fill.addColorStop(0, 'rgba(' + tone + ',.42)')
    fill.addColorStop(0.62, 'rgba(' + tone + ',.21)')
    fill.addColorStop(1, 'rgba(' + tone + ',0)')
    ctx.save()
    ctx.translate(256 + 193 * x, y)
    ctx.scale(1.25, 0.77)
    ctx.fillStyle = fill
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
    ctx.restore()
  }
  // Break up the soft silhouette with a few octaves of drifting vapour.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const field = Float32Array.from({ length: 128 * 128 }, () => random() - 0.5)
  function noise(x, y) {
    const a = Math.floor(x),
      b = Math.floor(y)
    const u = x - a,
      v = y - b,
      i = a + b * 128
    return (
      (field[i & 16383] * (1 - u) + field[(i + 1) & 16383] * u) * (1 - v) +
      (field[(i + 128) & 16383] * (1 - u) + field[(i + 129) & 16383] * u) * v
    )
  }
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (!pixels.data[i + 3]) continue
    const x = (i / 4) % 512,
      y = Math.floor(i / 2048)
    const w =
      noise(x / 31, y / 23) + noise(x / 13, y / 11) * 0.61 + noise(x / 5, y / 5) * 0.28 + noise(x, y) * 0.09
    pixels.data[i + 3] *= 0.85 + 0.84 * w
  }
  ctx.putImageData(pixels, 0, 0)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

function cloudBanks(root, r, random) {
  const maps = [cloudMap(random), cloudMap(random)]
  const count = r.section === 1 ? (innerWidth < 760 ? 16 : 24) : 10
  for (let i = 0; i < count; i++) {
    const s = ((i + random()) * r.length) / count
    const width = 29 + random() * 44
    const mist = new T.Sprite(
      new T.SpriteMaterial({
        map: maps[i % 2],
        opacity: r.section === 1 ? 0.82 : 0.42,
        depthWrite: false,
      }),
    )
    const y = altitude(s, r.land) + 9 - random() * 18
    mist.position.set((i % 2 ? -1 : 1) * (16 + width * 0.36), y, -s)
    mist.scale.set(width, width * (0.24 + random() * 0.14), 1)
    mist.userData.restX = mist.position.x
    root.add(mist)
  }
}

function groves(root, trees) {
  const { geometry, map } = spruceCrown(true)
  const leaf = new T.MeshLambertMaterial({
    map,
    side: T.DoubleSide,
    vertexColors: true,
    alphaTest: 0.34,
  })
  const trunk = new T.CylinderGeometry(0.009, 0.035, 0.76, 6)
  const bark = new T.MeshLambertMaterial({ color: 0x593d33 })
  // Split by distance so trees far behind the camera and outside the
  // local shadow frustum cost no vertex work.
  const blocks = new Map()
  for (const tree of trees) {
    const key = Math.floor(tree.s / 64)
    if (!blocks.has(key)) blocks.set(key, [])
    blocks.get(key).push(tree)
  }
  for (const [index, block] of blocks) {
    const firs = new T.InstancedMesh(geometry, leaf, block.length)
    const logs = new T.InstancedMesh(trunk, bark, block.length)
    const tree = new T.Object3D()
    for (const [i, { x, y, s, h, angle }] of block.entries()) {
      tree.position.set(x, y, -s)
      tree.rotation.y = angle
      tree.scale.setScalar(h)
      tree.updateMatrix()
      firs.setMatrixAt(i, tree.matrix)
      tree.position.y += h * 0.28
      tree.updateMatrix()
      logs.setMatrixAt(i, tree.matrix)
    }
    firs.castShadow = firs.receiveShadow = logs.castShadow = true
    firs.userData.start = logs.userData.start = index * 64
    root.add(firs, logs)
  }
}

// A meltwater stream gives the pilot a moving reference for speed and drift.
// Outer strips sit under the snow, leaving a narrow shelf of blue ice.
const bed = (s) => 7.4 * sin(0.043 * s) + 3.1 * sin(0.092 * s + 3)
const radius = (s) => 1.7 + 0.38 * sin(0.16 * s) + 0.23 * cos(0.35 * s)
const valleyFloor = (s, land) => max(0, altitude(s, land) - 20)
const openWater = (s, land) => smoothstep(altitude(s, land), 16, 20)
function stream(root, r) {
  const banks = [-1.4, -1, -0.82, -0.66, -0.28, 0.12, 0.55, 0.76, 1, 1.4]
  const palette = [
    0x94bfdb, 0xcbeaff, 0x88c4d8, 0x4b91a7, 0x2b637f, 0x31748a, 0x47889f, 0x9dd7e5, 0xc5edfc, 0x91bed4,
  ]
  const end = r.land ? r.length - 166 : r.length + 108
  const geometry = new T.PlaneGeometry(1, 1, banks.length - 1, end)
  const pos = geometry.attributes.position
  const colors = new T.Float32BufferAttribute(new Float32Array(pos.count * 4), 4)
  const tint = new T.Color()
  const frost = new T.Color(0xc8e6f7)
  for (let j = 0; j <= end; j++) {
    const s = end - j
    const x = bed(s)
    // Follow the same floor as the channel, including the flat on the
    // valley approach. Freeze from both banks before burying the ice.
    const thaw = openWater(s, r.land)
    const surface = valleyFloor(s, r.land) - 0.21 - 1.35 * (1 - thaw) ** 3
    const width = radius(s)
    for (let k = 0; k < banks.length; k++) {
      const i = j * banks.length + k
      const edge = banks[k]
      const n = sin(s * 2.9 + edge * 31)
      pos.setXYZ(i, x + edge * width * (1 + 0.043 * n), surface + 0.055 * edge * edge, -s)
      tint.set(palette[k]).multiplyScalar(1 + 0.09 * n + 0.13 * cos(s * 0.47 + edge * 1.4))
      const exposure = altitude(s, r.land) - 2 * abs(edge) + 0.15 * n
      tint.lerp(frost, 1 - smoothstep(exposure, 18.4, 22))
      // Let the snow texture show through before the ice meets the
      // terrain. The banks disappear first, leaving a tapered centre.
      colors.setXYZW(i, tint.r, tint.g, tint.b, smoothstep(exposure, 19.1, 21.4))
    }
  }
  geometry.setAttribute('color', colors)
  geometry.computeVertexNormals()
  const creek = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.31, transparent: true, depthWrite: false }),
  )
  creek.receiveShadow = true
  root.add(creek)
}

export function valley(r, cabin) {
  const group = new T.Group()
  const random = rng(3701 + r.section)
  // Maintain a flat landing strip and a navigable channel within the banks.
  function terrain(x, s) {
    const a = abs(x)
    const bottom = r.kite ? valleyFloor(s, r.land) : -2
    const gap = abs(x - bed(s)) / radius(s)
    const thaw = r.kite ? openWater(s, r.land) : 0
    const edge = smoothstep(gap, 0.63, 1.33)
    const foot = r.kite ? 15 : 14
    const d = max(0, a - foot)
    const folds = sin(s * 0.053 + x * 0.082) + cos(s * 0.117 - x * 0.04)
    const step = sin(s * 0.29 + x * 0.22) + sin(x * 0.37 - s * 0.17)
    const ridge =
      d *
      (0.4 + folds * 0.105 + 0.032 * step + 0.09 * sin(x * 0.097 - s * 0.023)) *
      (1 - smoothstep(d, 50, 123))
    const crag =
      smoothstep(d, 5, 26) *
      (sin(x * 1.1 + s * 0.46) * 0.47 + 0.63 * sin(s * 0.94 - x * 0.78) + 0.24 * cos(x * 1.74 + s * 1.3))
    const powder = 0.56 * sin(x * 0.37 + s * 0.05) + 0.28 * step + 0.09 * cos(x + s * 0.68)
    const runoff = r.land ? 1 - smoothstep(s, r.length - 195, r.length - 130) : 1
    const bank = -0.72 + edge * 0.91
    return (
      bottom +
      ridge +
      crag +
      (1 - smoothstep(gap, 1.36, 2.25)) * thaw * bank +
      (r.kite ? runoff + (1 - runoff) * smoothstep(a, 13, 24) : smoothstep(a, 14, 22)) *
        powder *
        (1 - thaw * (1 - smoothstep(gap, 1, 2.5)))
    )
  }
  // Cut a shelf only where a boathouse stands. Keep the natural shoreline
  // elsewhere, and use the same surface for the snow mesh and tree roots.
  const shelves = new Set()
  const spacing = 74
  const firstSite = (x) => (x > 0 ? 0 : 32)
  function nearestSite(x, s) {
    const offset = firstSite(x)
    return Math.round((s - offset) / spacing) * spacing + offset
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i <= r.length / spacing; i++) {
      const s = i * spacing + firstSite(side)
      const y = terrain(side * (r.kite ? 16 : 22), s)
      if (y < 0) continue
      if (r.kite) cabin(side * 16, y - 0.52, -s, i % 3)
      else {
        shelves.add(s)
        cabin(side * 23.5, 0.5, -s, i % 3)
      }
    }
  }
  function level(x, s) {
    const height = terrain(x, s)
    if (r.kite || height < 0 || abs(x) > 35) return height
    const site = nearestSite(x, s)
    let edge = shelves.has(site) ? max(abs(s - site) - 5, abs(x) - 27) : 8
    // The lighthouse quays share the same low shelf on the right bank.
    if (x > 0) {
      for (const port of r.ports) edge = min(edge, max(abs(s - port - 2.4) - 4, x - 22))
    }
    if (edge >= 8) return height
    return min(height, 0.18 + 0.08 * max(0, abs(x) - 21) + height * smoothstep(edge, 0, 8))
  }
  const compact = innerWidth < 760
  const across = compact ? 80 : 138,
    rows = compact ? 236 : 390
  const ground = new T.PlaneGeometry(1, 1, across, rows)
  const pos = ground.attributes.position
  const colors = new T.Float32BufferAttribute(new Float32Array(pos.count * 3), 3)
  const tint = new T.Color(),
    stone = new T.Color(0x526382)
  for (let j = 0; j <= rows; j++) {
    const s = (1 - j / rows) * (r.length + 180) - 35
    for (let i = 0; i <= across; i++) {
      const u = (i / across) * 2 - 1
      // Align the central vertices with the creek banks so that the colour
      // boundary stays smooth even at the lower mobile tessellation.
      const lateral = u * (51 + u * u * 84)
      const x = r.kite ? lateral + bed(s) * (1 - smoothstep(abs(lateral), 4, 22)) : lateral
      const y = level(x, s)
      const idx = j * (across + 1) + i
      pos.setXYZ(idx, x, y, -s)
      ground.attributes.uv.setXY(idx, x / 9, s / 9)
      const slope = Math.hypot(level(x + 1, s) - y, level(x, s + 1) - y)
      const gully = sin(x * 0.34 + s * 0.12) + cos(s * 0.33 - x * 0.04)
      tint.set(0xe3efff).lerp(stone, smoothstep(slope + gully * 0.15, 0.66, 1.29))
      tint.multiplyScalar(0.89 + random() * 0.085 + gully * 0.039)
      colors.setXYZ(idx, tint.r, tint.g, tint.b)
    }
  }
  ground.setAttribute('color', colors)
  ground.computeVertexNormals()
  const surface = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92 })
  calderaFinish(surface, 'snow', { strength: 0.38, contrast: 0.48 })
  const land = new T.Mesh(ground, surface)
  land.receiveShadow = true
  group.add(land)
  const trees = []
  for (const side of [-1, 1]) {
    for (let cluster = 0; cluster < (r.kite ? 46 : 32); cluster++) {
      const bank = 21 + random() * 22
      const along = random() * (r.length + 76) - 12
      for (let n = 0; n < (compact ? 2 : 6); n++) {
        const x = side * max(r.kite ? 14 : 19, bank + random() * 16 - 8)
        const s = along + random() * 19 - 9
        const y = level(x, s)
        const cabinS = nearestSite(x, s)
        if (y < -0.1 || (abs(x) < (r.kite ? 27 : 30) && abs(s - cabinS) < 6)) continue
        trees.push({ x, y: y - 0.4, s, h: 3.4 + random() * 6.7, angle: random() * 6.28 })
      }
    }
  }
  for (const { x, s } of r.rocks) {
    if (!(abs(x) > 7 && s % 3 < 1)) trees.push({ x, s, y: 1.75, h: 4.6, angle: s })
  }
  if (r.kite && r.land) {
    for (const x of [-21, -8, 7, 11, 24]) {
      const s = r.length + 10 + random() * 9
      trees.push({ x, s, y: level(x, s) - 0.36, h: 4 + random() * 6, angle: s })
    }
  }
  groves(group, trees)
  if (r.kite) {
    stream(group, r)
    cloudBanks(group, r, random)
  }
  return group
}
