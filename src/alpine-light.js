import { iceWindow } from './gi/course-field.js'
import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { courseLighting } from './gi/course-light.js'
import { finishGateLayout } from './diorama-scale.js'
import { EDGE, profile } from './jump.js'
import { forestLift } from './crossing.js'

function jumpLights({ height }) {
  const sources = []
  const blockers = []
  // Amber reflection along the timber cheeks. A pair of low pilot lights
  // on the outside faces marks the end of the table, clear of the ski.
  for (const side of [-1, 1]) {
    for (let s = 1; s < EDGE - 2; s += 4) sources.push([side * 1.04, s, 0.18, 1.5])
    sources.push([side * 1.12, EDGE - 0.09, 0.85, 1.4, profile(EDGE) + 0.26])
    for (let i = 0; i < 6; i++) blockers.push([side * 2.03, EDGE - 1 - i * 2.8, 0.18, 0.28])
  }
  sources.push([-5.3, 13.3, 0.7, 2.4])
  blockers.push([-5.3, 13.8, 3.48, 0.19])
  // Clip a light onto the top edge of each metre board. Keep the
  // printed measurement and the opposite wind pennants unobstructed.
  for (let i = 1; i <= 4; i++) {
    const s = EDGE + 12.5 * i
    sources.push([-4.38, s, 0.88, 2, profile(s) + 1.85])
  }
  const s = EDGE + 27
  return {
    sources,
    blockers,
    tint: 0xffb765,
    strength: 0.7,
    birds: { x: 9, s, y: height(9, s) + 9, count: 4, spread: 6 },
    mist: [
      [-5, 13, 9, 1.25],
      [5, EDGE - 2, 9, 1.1],
      [-6, EDGE + 3, 13],
      [10, 43, 15],
      [-9, 58, 18],
      [4, 71, 18, 1.05],
      [-7, 85, 22],
      [3, 111, 26],
    ],
  }
}

function raceLights({ height, center, gate, LENGTH, obstacles }) {
  const sources = []
  const { posts, beam } = finishGateLayout()
  const blockers = posts.map(({ x }) => [x, LENGTH, 0.55, 0.7])
  for (const side of [-1, 1]) {
    const x = side * 10.35
    sources.push([x, 8.4, 1.05, 2.4, height(x, 8.5) + 2.48])
    // Flush lamps along the beam's front lower edge leave its full
    // underside clearance intact, including the raised snow crown.
    for (const offset of [2.4, 6, 9.7]) {
      sources.push([
        gate + side * offset,
        LENGTH - beam.depth / 2,
        1.12,
        2.15,
        beam.y - beam.height / 2 + 0.12,
      ])
    }
  }
  // Trail markers are fastened to the actual trunks on either side of
  // the crossing. Their screens also shelter the snow behind them.
  const s = forestLift.s
  for (const [x, at, kind, radius] of obstacles) {
    if (Math.abs(s - at) > 9) continue
    blockers.push([x, at, radius * 2, radius * 2])
    if (kind === 'pine') sources.push([x, at - 0.8 * radius, 1.15, 2.25, height(x, at) + 1.1])
  }
  return {
    sources,
    blockers,
    tint: 0xffba6e,
    birds: { x: -8, s: s - 22, y: height(-8, s - 22) + 9.5, spread: 8, count: 6 },
    mist: [9, 26, 52, 75, 101, 118, 141, 174, 197, 238, 265, 299, 338, 376, 404, 418, 434].map((at, i) => [
      center(at) + Math.cos(i * 2.4) * 6,
      at,
      19,
      1.25 + (i % 3) * 0.26,
    ]),
  }
}

// Find the hard-packed pockets on this seed. The patches sit in the same
// depressions as the physical ice, even on older recorded mountains.
function mountainLights({ seed, height, center, ice, powder, endless, obstacles, LENGTH }) {
  const sources = []
  const blockers = []
  for (const near of endless ? [] : [16, 100, 270, 522, 774]) {
    let best = 0,
      x,
      s
    for (let v = near; v < near + 35; v += 3) {
      for (let u = -15; u <= 15; u += 3) {
        const at = center(v) + u
        const value = ice(at, v)
        if (value > best) {
          best = value
          x = at
          s = v
        }
      }
    }
    if (best > 0.35) sources.push([x, s, 0.94 * best, 3.5])
  }
  // Frozen blue light at the snow-covered summit cairn.
  if (!endless) sources.push([-9.84, 2.3, 0.8, 2.65])
  if (!endless) {
    for (const [x, s, , r] of obstacles) {
      if (sources.some(([a, b]) => Math.abs(x - a) < 13 && Math.abs(s - b) < 13))
        blockers.push([x, s, 2 * r, 2 * r])
    }
  }
  const s = 52 + (seed % 17)
  const x = center(s) + (seed % 2 ? 9 : -9)
  const mist = []
  if (!endless) {
    for (let at = 12; at < LENGTH; at += 48) {
      const u = center(at) + Math.sin(seed + at * 0.16) * 8
      mist.push([u, at, 25, 1.87, 0.43 + powder(u, at) * 0.3])
    }
  }
  return {
    sources,
    blockers,
    mist,
    field: endless ? iceWindow(ice, height) : undefined,
    tint: 0x68caff,
    strength: 0.8,
    birds: { x, s, y: height(x, s) + 13, spread: 9, count: 5 },
  }
}

// One draw per visible station. The lens and dark rubber surround are
// fixed to the course, independent of the rider's moving headlamp.
function fixtures(scene, sources) {
  const geo = new RoundedBoxGeometry(1, 1, 1, 1, 0.18)
  const mat = new T.MeshBasicMaterial()
  const stations = new Map()
  for (const [x, s, , , y] of sources) {
    if (y == null) continue
    const key = Math.floor(s / 84)
    if (!stations.has(key)) stations.set(key, [])
    stations.get(key).push([x, y, -s])
  }
  const meshes = []
  const matrix = new T.Matrix4()
  const bezel = new T.Color(0x283341)
  const lens = new T.Color(0xffe6a3).multiplyScalar(1.65)
  for (const lamps of stations.values()) {
    const mesh = new T.InstancedMesh(geo, mat, lamps.length * 2)
    lamps.forEach(([x, y, z], i) => {
      mesh.setMatrixAt(2 * i, matrix.makeScale(0.39, 0.21, 0.19).setPosition(x, y, z))
      mesh.setMatrixAt(2 * i + 1, matrix.makeScale(0.31, 0.132, 0.07).setPosition(x, y, z + 0.098))
      mesh.setColorAt(2 * i, bezel)
      mesh.setColorAt(2 * i + 1, lens)
    })
    scene.add(mesh)
    const depths = lamps.map((p) => -p[2])
    meshes.push([mesh, Math.min(...depths), Math.max(...depths)])
  }
  return {
    update(s) {
      for (const [mesh, near, far] of meshes) mesh.visible = far - s > -35 && near - s < 109
    },
    dispose() {
      for (const [mesh] of meshes) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      geo.dispose()
      mat.dispose()
    },
  }
}

// Stable slots in an absolute grid: a turn or replay cut only replaces
// rows outside the mist fade range. Never query or mutate physics chunks.
function mistWindow({ seed, powder }) {
  let lastX, lastS
  const rows = []
  return (x, s) => {
    const cx = Math.round(x / 76)
    const cs = Math.round(s / 48)
    if (cx === lastX && cs === lastS) return
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cs - 2; j <= cs + 2; j++) {
        if (Math.abs(i - lastX) <= 1 && Math.abs(j - lastS) <= 2) continue
        const phase = seed + i * 19.4 + j * 3.84
        const u = i * 76 + Math.sin(phase) * 12
        const v = j * 48 + Math.cos(phase * 2.4) * 9
        const index = (((i % 3) + 3) % 3) * 5 + (((j % 5) + 5) % 5)
        rows[index] = [u, v, 39, 1.8, 0.42 + 0.36 * powder(u, v)]
      }
    }
    lastX = cx
    lastS = cs
    return rows.slice()
  }
}

export function alpineLight(scene, terrain, options) {
  const config = terrain.jump
    ? jumpLights(terrain)
    : terrain.free
      ? mountainLights(terrain)
      : raceLights(terrain)
  const stream = terrain.endless && mistWindow(terrain)
  if (stream) config.mist = stream(0, 0)
  const lights = courseLighting(scene, { ...options, ...config, height: terrain.height })
  const markers = terrain.free ? null : fixtures(scene, config.sources)
  return {
    ...lights,
    update(time, x, s, evening) {
      const rows = stream && stream(x, s)
      if (rows) lights.setMist(rows)
      markers?.update(s)
      lights.update(time, s, evening, x)
    },
    dispose() {
      markers?.dispose()
      lights.dispose()
    },
  }
}
