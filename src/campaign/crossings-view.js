import * as T from 'three/webgpu'
import { createRenderHost } from '../core/render-host.js'
import { altitude, centre } from './crossings.js'

const { sin, cos, PI } = Math
const navy = 0x19324c,
  red = 0xdc3b27,
  cream = 0xfff2ca,
  snow = 0xf5fbff,
  yellow = 0xffb528
const paints = new Map()
const cube = new T.BoxGeometry(),
  orb = new T.IcosahedronGeometry(1, 0),
  cone = new T.ConeGeometry(1, 1, 8),
  pole = new T.CylinderGeometry(1, 1, 1, 10)
function part(root, shape, tint, x, y, z, w = 1, h = 1, d = 1) {
  if (!paints.has(tint))
    paints.set(tint, new T.MeshStandardMaterial({ color: tint, roughness: 0.74, side: T.DoubleSide }))
  const obj = new T.Mesh(shape, paints.get(tint))
  root.add(obj)
  obj.position.set(x, y, z)
  obj.scale.set(w, h, d)
  return obj
}
const box = (root, ...args) => part(root, cube, ...args)
const oval = (root, ...args) => part(root, orb, ...args)
function group(parent, x = 0, y = 0, z = 0) {
  const obj = new T.Group()
  obj.position.set(x, y, z)
  parent.add(obj)
  return obj
}
// Merge the landscape into instance batches. Every cliff, tree and window
// shares its mesh with the corresponding shape on the opposite shore.
function batch(root) {
  root.updateMatrixWorld(true)
  const sets = new Map()
  root.traverse((o) => {
    if (!o.isMesh) return
    if (!sets.has(o.geometry)) sets.set(o.geometry, [])
    sets.get(o.geometry).push(o)
  })
  root.clear()
  for (const [shape, items] of sets) {
    const all = new T.InstancedMesh(shape, new T.MeshStandardMaterial({ roughness: 0.85 }), items.length)
    items.forEach((o, i) => {
      all.setMatrixAt(i, o.matrixWorld)
      all.setColorAt(i, o.material.color)
    })
    root.add(all)
  }
}
function pine(root, x, y, z, h) {
  part(root, pole, 0x534b44, x, y + h * 0.21, z, h * 0.046, h * 0.5, h * 0.046)
  for (let i = 0; i < 3; i++) {
    const width = h * (0.26 - 0.05 * i)
    const base = y + h * (0.36 + 0.21 * i)
    part(root, cone, 0x18424a, x, base, z, width, h * 0.48, width)
    part(root, cone, 0xe0eff4, x, base + h * 0.05, z, width * 0.91, h * 0.44, width * 0.91)
  }
}
function lodge(root, x, y, z, color) {
  box(root, color, x, y + 1.7, z, 5, 3.5, 5)
  for (const side of [-1, 1]) {
    box(root, snow, x + side * 1.45, y + 4, z, 3.8, 0.42, 6).rotation.z = -side * 0.54
    box(root, cream, x + side * 1.3, y + 2, z + 2.53, 1.03, 1.35, 0.1)
    box(root, yellow, x + side * 1.3, y + 2, z + 2.6, 0.8, 1.14, 0.1)
    box(root, navy, x + side * 1.3, y + 2, z + 2.66, 0.08, 1.17, 0.1)
  }
  box(root, navy, x, y + 1.1, z + 2.55, 1.15, 2.3, 0.15)
  box(root, 0x74564e, x + 1, y + 4.7, z - 1, 0.76, 2, 0.65)
}
function beacon(root, x, y, z) {
  part(root, pole, cream, x, y + 3, z, 1.65, 6, 1.65)
  part(root, pole, red, x, y + 3.5, z, 1.68, 1.45, 1.68)
  part(root, pole, navy, x, y + 6, z, 2.1, 0.38, 2.1)
  part(root, pole, yellow, x, y + 6.9, z, 1.19, 1.55, 1.19)
  part(root, cone, red, x, y + 8.3, z, 1.9, 1.5, 1.9)
  for (const side of [-1, 1]) box(root, navy, x + side, y + 7, z + 0.65, 0.14, 1.6, 0.14)
}
function dock(root, x, z, w = 9) {
  for (let i = 0; i < 11; i++) box(root, i % 2 ? 0xc89768 : 0xb78158, x, 0.43, z - i * 0.48, w, 0.28, 0.45)
  for (const side of [-1, 1])
    for (const end of [0, -4.8]) {
      part(root, pole, navy, x + side * (w * 0.5 - 0.25), 0.5, z + end, 0.25, 2, 0.25)
      part(root, pole, cream, x + side * (w * 0.5 - 0.25), 1.45, z + end, 0.29, 0.38, 0.29)
    }
}
function landscape(scene, r) {
  const root = group(scene)
  let seed = 741 + 17 * r.section
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
  const floor = (s) => (r.kite ? Math.max(0.01, altitude(s, r.land) - 17) : 0)
  // Distant ridges in progressively cooler layers.
  for (let k = 0; k < 3; k++)
    for (let i = -3; i < 20; i++)
      for (const side of [-1, 1]) {
        const z = i * 42,
          h = 25 + k * 25 + rand() * 38,
          x = side * (63 + k * 64 + rand() * 34)
        const tint = [0x648099, 0x7486a3, 0x8996b7][k]
        const peak = part(root, cone, tint, x, floor(z), -z, 55, h * 2, 68)
        peak.rotation.y = rand()
        const cap = part(root, cone, snow, x, floor(z) + h * 0.34, -z, 36.8, h * 1.34, 45.56)
        cap.rotation.y = peak.rotation.y
      }
  for (let i = 0; i < 16; i++) {
    const x = (rand() - 0.5) * 470,
      h = 25 + rand() * 36
    part(root, cone, 0x466581, x, 8, -r.length - 110 - rand() * 40, 51, h * 1.7, 66)
  }
  for (let i = -2; i < r.length / 13 + 4; i++)
    for (const side of [-1, 1]) {
      const s = i * 13,
        x = side * (31 + rand() * 15),
        h = 4 + rand() * 15,
        y = floor(s)
      oval(root, 0x465f75, x, y - 2, -s, 16, h, 22)
      oval(root, 0xd2e3f3, x, y + h * 0.38, -s, 15.9, h * 0.7, 21)
      for (let j = 0; j < 5; j++)
        pine(root, x + rand() * 12 - 6, y + h * 0.65, -s + rand() * 8 - 4, 3 + rand() * 7)
      if (i % 4 === 0) {
        const shore = side * 22
        oval(root, 0xb8d0de, shore, y - 1, -s, 7, 3, 10)
        lodge(root, shore, y + 1, -s, i % 3 ? red : yellow)
        if (!r.kite) dock(root, shore - side * 3, -s + 6)
      }
    }
  if (r.kite) {
    box(root, 0xdce9ef, 0, 0.01, -r.length / 2, 105, 0.04, r.length + 140)
    const ang = Math.atan(0.098)
    const len = (altitude(0, r.land) - 17) / 0.098
    box(
      root,
      0xc4dced,
      0,
      (len * 0.5 - 30) * 0.098,
      -(len * 0.5 + 30),
      100,
      0.31,
      (len + 80) / cos(ang),
    ).rotation.x = -ang
    for (let j = 0; j < 120; j++) {
      const s = rand() * r.length,
        x = (rand() > 0.5 ? 1 : -1) * (5 + rand() * 22)
      if (r.land && s > r.length - 145) continue
      pine(root, x, floor(s) - 1, -s, 2.5 + rand() * 5)
    }
    for (let i = 0; i < 16; i++) {
      const s = rand() * r.length
      for (let j = 0; j < 4; j++) oval(root, snow, Math.sin(i) * 107 + j * 6, 86 + rand() * 6, -s, 12, 4, 6)
    }
  } else {
    for (const rock of r.rocks) {
      const { x, s, radius } = rock
      oval(root, 0x3f5467, x, -0.25, -s, radius * 1.24, 2.55, radius * 1.24)
      oval(root, snow, x, 0.62, -s, radius, 1.88, radius)
      if (Math.abs(x) > 7 && s % 3 < 1) beacon(root, x, 1.8, -s)
      else pine(root, x, 1.6, -s, 4.1)
    }
    for (const p of r.ports) {
      dock(root, 12, -p, 8)
      beacon(root, 14, 0.55, -p - 3)
      for (const side of [-1, 1])
        for (const dist of [0, 12]) {
          const x = side * 12
          part(root, pole, cream, x, 1, -p + dist, 0.14, 3, 0.14)
          box(root, yellow, x, 2.5, -p + dist, 2.8, 1.5, 0.2)
          for (let j = -1; j <= 1; j++)
            box(root, navy, x + j * 0.83, 2.5, -p + dist + 0.12, 0.35, 1.4, 0.03).rotation.z = -0.35
        }
    }
    for (let j = 0; j < 220; j++)
      oval(root, 0xe8ffff, (rand() - 0.5) * 37, 0.048, -rand() * r.length, 0.42 + rand(), 0.015, 0.085)
  }
  if (r.land) {
    if (!r.kite) {
      dock(root, 0, -r.length - 2, 13)
      beacon(root, 9, 0.6, -r.length - 5)
      lodge(root, 0, 0.5, -r.length - 6, red)
    } else {
      for (let i = 0; i < 19; i++) box(root, i % 2 ? red : cream, 0, 0.07, -r.length + i * 2, 7, 0.03, 0.68)
      for (let i = 0; i < 3; i++) lodge(root, (i - 1) * 12, 0, -r.length - 17, i === 1 ? red : yellow)
    }
  }
  for (const side of [-1, 1]) {
    const high = r.kite && !r.land ? altitude(r.length, false) : 0
    // Leave room for the nose beyond the pilot or hull centre. Only the
    // landing and docking sections require a narrow approach.
    const x = side * (r.land ? 3.8 : 8),
      z = -r.length - (r.kite ? 3.5 : 2)
    part(root, pole, navy, x, 3 + high / 2, z, 0.13, 6 + high, 0.13)
    box(root, red, x + side, 5.18 + high, z, 2, 1.48, 0.1)
    box(root, cream, x + side, 5.18 + high, z + 0.07, 1.9, 0.31, 0.06)
  }
  batch(root)
  return root
}
function courier(root, kite) {
  const body = group(root)
  if (kite) {
    // Two folded wings, cloth panels above the timber spars.
    for (const side of [-1, 1]) {
      const wing = group(body)
      wing.rotation.z = side * 0.16
      for (let i = 0; i < 6; i++) {
        const panel = new T.BufferGeometry()
        const edge = (n) => [side * n * 0.52, 0, 1.22 - Math.abs(n - 3) * 0.14]
        panel.setAttribute(
          'position',
          new T.Float32BufferAttribute([0, 0.03, -2, ...edge(i), ...edge(i + 1)], 3),
        )
        panel.computeVertexNormals()
        part(wing, panel, [red, navy, cream, red, yellow, red][i], 0, 0, 0)
      }
      const spar = box(wing, navy, side * 1.56, -0.03, -0.601, 0.08, 0.08, 4.2)
      spar.rotation.y = side * 0.84
      box(wing, navy, side * 0.73, -0.81, 0, 0.048, 2.2, 0.05).rotation.z = -side * 0.74
    }
    box(body, 0xc28642, 0, 0.03, -0.45, 0.11, 0.09, 3.15)
    oval(body, navy, 0, -1.47, 0, 0.46, 0.62, 0.39)
    oval(body, yellow, 0, -0.85, 0, 0.42, 0.37, 0.38)
    box(body, red, 0, -1.24, 0.05, 0.94, 0.13, 0.68)
    box(body, cream, 0, -1.55, 0.44, 0.68, 0.41, 0.08)
    for (const side of [-1, 1])
      box(body, red, side * 0.14, -1.48, 0.5, 0.36, 0.052, 0.04).rotation.z = side * 0.49
    box(body, navy, 0, -2.1, 0.05, 0.23, 0.12, 1.83)
  } else {
    part(body, pole, red, 0, 0.49, 0, 1.18, 0.84, 2.38)
    part(body, pole, cream, 0, 0.83, 0, 1.26, 0.13, 2.49)
    part(body, pole, 0xbc6845, 0, 0.925, 0, 1.19, 0.07, 2.34)
    box(body, cream, 0, 1.39, -0.52, 1.75, 0.94, 1.62)
    box(body, navy, 0, 2.1, -0.52, 1.58, 0.56, 1.44)
    for (const side of [-1, 1]) {
      box(body, cream, 0.75 * side, 2.1, -0.52, 0.1, 0.58, 1.51)
      box(body, cream, 0.29 * side, 2.1, 0.23, 0.07, 0.58, 0.05)
      box(body, navy, 0.81 * side, 1.23, 1.04, 0.26, 0.49, 0.85)
    }
    box(body, red, 0, 2.43, -0.52, 1.93, 0.18, 1.8)
    box(body, navy, 0, 3, -0.5, 0.072, 1.28, 0.07)
    box(body, yellow, 0.3, 3.43, -0.49, 0.57, 0.31, 0.05)
    box(body, yellow, 0, 1.29, 1, 0.96, 0.62, 0.82)
    box(body, red, 0, 1.605, 1, 0.12, 0.04, 0.85)
    part(body, new T.TorusGeometry(0.33, 0.086, 8, 20), red, 0, 1.41, 0.37)
  }
  return body
}
const ring = new T.TorusGeometry(3.5, 0.19, 8, 52)
const highlight = new T.TorusGeometry(3.5, 0.21, 6, 5, 0.21)
const vortex = new T.TorusGeometry(3.15, 0.06, 6, 34, 4.2)
const halo = new T.TorusGeometry(2.75, 0.052, 6, 40)
function marker(parent, r) {
  const obj = group(parent)
  if (r.kite) {
    part(obj, ring, yellow, 0, 0, 0)
    for (let i = 0; i < 8; i++) part(obj, highlight, cream, 0, 0, 0).rotation.z = (i * PI) / 4
    if (!r.section)
      for (let i = 0; i < 3; i++) {
        const loop = part(obj, vortex, yellow, 0, i * 1.32 - 2, 0)
        loop.rotation.x = PI * 0.5
        loop.rotation.z = i * 1.53
      }
  } else if (r.section) {
    box(obj, 0xba5925, 0, 0.57, 0, 1.85, 1.14, 1.5)
    box(obj, yellow, 0, 1.18, 0, 1.95, 0.15, 1.6)
    box(obj, cream, 0, 0.78, 0.78, 1.65, 0.87, 0.12)
    for (const side of [-1, 1])
      box(obj, red, side * 0.39, 0.91, 0.87, 0.95, 0.12, 0.05).rotation.z = side * 0.56
    part(obj, halo, yellow, 0, 0.23, 0).rotation.x = -PI / 2
    part(obj, cone, yellow, 0, 2.5, 0, 0.51, 0.87, 0.5).rotation.x = PI
  } else
    for (const side of [-1, 1]) {
      const x = side * 3.25
      part(obj, pole, red, x, 0.45, 0, 0.61, 1.1, 0.61)
      part(obj, pole, snow, x, 0.72, 0, 0.63, 0.27, 0.63)
      part(obj, pole, navy, x, 1.77, 0, 0.078, 1.94, 0.078)
      box(obj, yellow, x - side * 0.48, 2.25, 0, 1, 0.66, 0.1)
    }
  return obj
}
function skyTexture(aspect) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const c = canvas.getContext('2d')
  const g = c.createLinearGradient(0, 0, 0, 280)
  g.addColorStop(0, '#2673b3')
  g.addColorStop(0.64, '#90d4e6')
  g.addColorStop(1, '#ffedc9')
  c.fillStyle = g
  c.fillRect(0, 0, 512, 512)
  c.translate(324, 92)
  c.scale(1 / aspect, 1)
  const sun = c.createRadialGradient(0, 0, 11, 0, 0, 108)
  sun.addColorStop(0, '#fffef3')
  sun.addColorStop(0.03, '#ffecbc99')
  sun.addColorStop(1, '#ffe2a500')
  c.fillStyle = sun
  c.fillRect(-108, -108, 216, 216)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  return texture
}
function wakes(scene) {
  const pool = new T.InstancedMesh(orb, new T.MeshBasicMaterial({ color: 0xc4f6f4 }), 84)
  pool.frustumCulled = false
  scene.add(pool)
  const p = new T.Object3D()
  const track = []
  return (r) => {
    if (!track.length || track.at(-1).tick > r.tick) track.length = 0
    if (!track.length || r.tick - track.at(-1).tick >= 5) track.push({ x: r.x, s: r.s, tick: r.tick })
    if (track.length > 42) track.shift()
    pool.count = 0
    for (const pos of track) {
      const age = (r.tick - pos.tick) / 120
      if (age > 2) continue
      for (const side of [-1, 1]) {
        p.position.set(pos.x + side * (0.75 + age * 1.7), 0.1, -pos.s + 1.56)
        p.scale.set(0.28, 0.038, 0.42).multiplyScalar(1 - age * 0.4)
        p.rotation.y = side * 0.38
        p.updateMatrix()
        pool.setMatrixAt(pool.count++, p.matrix)
      }
    }
    pool.instanceMatrix.needsUpdate = true
  }
}
export async function build(canvas, r) {
  const host = await createRenderHost(canvas, { tier: 1, mobile: innerWidth < 760, antialias: true })
  const { renderer } = host
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(56, 1, 0.14, 740)
  host.viewport(camera)
  let aspect
  scene.fog = new T.FogExp2(0xc1deef, 0.0068)
  const light = new T.DirectionalLight(0xffdeb3, 2.12)
  light.position.set(60, 89, 41)
  scene.add(light, new T.HemisphereLight(0xe5f6ff, 0xa3b5db, 1.92))
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const rider = courier(scene, r.kite)
  let wake, seascape
  if (!r.kite) {
    const water = new T.PlaneGeometry(140, 520, 64, 240)
    water.rotateX(-PI / 2)
    const mat = new T.MeshStandardMaterial({
      color: 0x0e7892,
      roughness: 0.33,
      metalness: 0.12,
      flatShading: true,
    })
    seascape = new T.Mesh(water, mat)
    seascape.position.z = -210
    scene.add(seascape)
    wake = wakes(scene)
  }
  let terrain, markers, section
  function reset(state) {
    if (section === state.section) return
    if (terrain) {
      terrain.children.forEach((mesh) => {
        mesh.dispose()
        mesh.material.dispose()
      })
      scene.remove(terrain)
    }
    section = state.section
    terrain = landscape(scene, state)
    for (const m of markers ?? []) scene.remove(m)
    markers = state.targets.map(() => marker(scene, state))
  }
  reset(r)
  function draw(r, phase, time) {
    host.frame(phase, { idle: phase !== 'run' })
    const t = phase === 'ready' && !reduced.matches ? time : r.tick / 120
    const kite = r.kite
    const sway = reduced.matches ? 0 : 1
    if (aspect !== camera.aspect) {
      aspect = camera.aspect
      camera.updateProjectionMatrix()
      scene.background?.dispose()
      scene.background = skyTexture(aspect)
    }
    const portrait = camera.aspect < 0.8
    if (seascape) {
      const pos = seascape.geometry.attributes.position
      for (let i = 0; i < pos.count; i++)
        pos.setY(
          i,
          0.055 * sin(pos.getX(i) * 1.47 + pos.getZ(i) * 0.8 + t * 1.7) +
            0.043 * cos(pos.getZ(i) * 2.18 - t * 1.32),
        )
      pos.needsUpdate = true
      wake(r)
    }
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i],
        p = r.targets[i]
      m.visible = i >= r.passed && i < r.passed + 4
      if (!m.visible) continue
      m.position.set(centre(r, p), p.y + (kite ? 1.1 : 0.09 * sin(t * 3 + i)), -p.s)
      if (!kite) m.rotation.z = 0.07 * sin(t * 2 + i)
    }
    rider.position.set(r.x, r.y + (kite ? 2.17 : 0.07 * cos(3 * t) * sway), -r.s)
    rider.rotation.set(
      kite ? Math.atan2(r.vy, r.v) : 0.045 * sin(3 * t) * sway,
      -Math.atan2(r.vx, r.v) * 0.53,
      -r.bank * (kite ? 0.48 : 0.13),
      'YXZ',
    )
    const x = r.x * (portrait ? 0.9 : 0.76)
    camera.position.set(
      x,
      r.y + (kite ? (portrait ? 12.3 : 6.8) : portrait ? 10.4 : 6),
      -r.s + (kite ? (portrait ? 22 : 12) : portrait ? 16 : 9),
    )
    camera.lookAt(portrait ? x * 0.48 : x, r.y - (kite ? 1 : 2), -r.s - (kite ? 18 : 14))
    renderer.render(scene, camera)
  }
  return { draw, reset }
}
