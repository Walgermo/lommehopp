import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createRenderHost } from '../core/render-host.js'
import { assets } from '../core/assets.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { daylight, valley } from './valley.js'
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
  skerry = new T.DodecahedronGeometry(1, 1),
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
    all.castShadow = all.receiveShadow = true
    root.add(all)
  }
}
function lodge(root, x, y, z, color) {
  box(root, 0x584c4b, x, y - 1.1, z, 5.16, 3.7, 5.16)
  box(root, color, x, y + 1.87, z, 5, 3.25, 5)
  for (let i = 0; i < 7; i++) box(root, color, x, y + 3.55 + 0.19 * i, z, 4.75 - 0.65 * i, 0.22, 5)
  box(root, cream, x, y + 3.29, z, 5.16, 0.14, 5.2)
  for (const side of [-1, 1]) {
    box(root, navy, x + side * 1.45, y + 3.79, z, 3.8, 0.24, 5.9).rotation.z = -side * 0.54
    box(root, cream, x + side * 2.45, y + 1.87, z + 2.5, 0.21, 3.19, 0.18)
    box(root, cream, x + side * 2.53, y + 2, z, 0.12, 1.35, 2.8)
    box(root, 0x394666, x + side * 2.63, y + 2, z, 0.1, 1.08, 2.57)
    box(root, cream, x + side * 2.69, y + 2, z, 0.08, 1.08, 0.12)
    box(root, snow, x + side * 1.45, y + 4, z, 3.8, 0.42, 6).rotation.z = -side * 0.54
    box(root, cream, x + side * 1.3, y + 2, z + 2.53, 1.03, 1.35, 0.1)
    box(root, yellow, x + side * 1.3, y + 2, z + 2.6, 0.8, 1.14, 0.1)
    box(root, navy, x + side * 1.3, y + 2, z + 2.66, 0.08, 1.17, 0.1)
  }
  box(root, navy, x, y + 1.1, z + 2.55, 1.15, 2.3, 0.15)
  box(root, 0x74564e, x + 1, y + 4.7, z - 1, 0.76, 2, 0.65)
  box(root, navy, x + 1, y + 5.75, z - 1, 0.92, 0.19, 0.82)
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
  const hills = valley(r, (x, y, z, tint) => {
    lodge(root, x, y, z, tint ? red : yellow)
    if (!r.kite) dock(root, x - Math.sign(x) * 4, z + 6)
  })
  let seed = 741 + 17 * r.section
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
  if (!r.kite) {
    for (const rock of r.rocks) {
      const { x, s, radius } = rock
      part(root, skerry, 0x3f5467, x, -0.25, -s, radius * 1.24, 2.55, radius * 1.24)
      part(root, skerry, snow, x, 0.62, -s, radius, 1.88, radius)
      if (Math.abs(x) > 7 && s % 3 < 1) beacon(root, x, 1.8, -s)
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
  root.add(hills)
  return root
}
async function courier(root, kite, uniforms) {
  const body = group(root)
  if (kite) {
    const [glider, { createJumper }] = await Promise.all([
      assets.model('/fjellposten/glider.glb', { priority: 'high' }),
      import('../jumper.js'),
    ])
    const wing = glider.scene.clone()
    wing.traverse((obj) => {
      if (obj.isMesh) obj.castShadow = obj.receiveShadow = true
    })
    body.add(wing)
    const pilot = createJumper(uniforms, { obstacles: [] })
    const { model, color, outfit } = playableWardrobe()
    pilot.setType(model, outfit)
    pilot.setColor(color)
    pilot.root.position.set(0, -2.17, 0)
    pilot.pose(0, 1, 0)
    body.add(pilot.root)
    box(body, navy, 0, -1.43, 0.38, 0.61, 0.47, 0.2)
    box(body, cream, 0, -1.43, 0.49, 0.52, 0.34, 0.035)
    for (const side of [-1, 1])
      box(body, red, side * 0.12, -1.39, 0.513, 0.3, 0.033, 0.015).rotation.z = side * 0.59
    return { body, pilot }
  }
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
  return { body }
}
const ring = new T.TorusGeometry(3.5, 0.21, 12, 64)
const highlight = mergeGeometries(
  Array.from({ length: 8 }, (_, i) => new T.TorusGeometry(3.5, 0.229, 10, 5, 0.19).rotateZ((i * PI) / 4)),
)
const edge = new T.RingGeometry(3.21, 3.79, 72)
const trim = new T.TorusGeometry(3.5, 0.047, 6, 80)
const vortex = new T.TorusGeometry(3.15, 0.06, 6, 34, 4.2)
const halo = new T.TorusGeometry(2.75, 0.052, 6, 40)
function marker(parent, r) {
  const obj = group(parent)
  if (r.kite) {
    // A contrasting binding keeps the next hoop legible on snow or cloud.
    part(obj, edge, 0x7b300e, 0, 0, -0.09)
    const rim = part(obj, ring, 0xff9a05, 0, 0, 0)
    rim.material.emissive.setHex(0xff7400)
    rim.material.emissiveIntensity = 0.75
    part(obj, trim, 0xffe17a, 0, 0, 0.193).material.emissive.setHex(0xffc548)
    part(obj, highlight, cream, 0, 0, 0)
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
        p.position.set(pos.x + side * (0.75 + age * 1.7 + 0.17 * sin(pos.tick * 2)), 0.1, -pos.s + 1.56)
        p.scale.set(0.19 + 0.08 * cos(pos.tick), 0.038, 0.32).multiplyScalar(1 - age * 0.4)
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
    camera = new T.PerspectiveCamera(56, 1, 0.14, 5800)
  host.viewport(camera)
  let aspect
  const sky = daylight(renderer, scene, camera, r)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const { body: rider, pilot } = await courier(scene, r.kite, sky.uniforms)
  let wake, seascape
  if (!r.kite) {
    const water = new T.PlaneGeometry(140, 520, 64, 240)
    water.rotateX(-PI / 2)
    const mat = new T.MeshStandardMaterial({
      color: 0x127d9a,
      roughness: 0.31,
      metalness: 0.12,
    })
    seascape = new T.Mesh(water, mat)
    seascape.position.z = -210
    seascape.receiveShadow = true
    scene.add(seascape)
    rider.traverse((obj) => {
      if (obj.isMesh) obj.castShadow = obj.receiveShadow = true
    })
    wake = wakes(scene)
  }
  // A scored hoop breaks into a short arc of gold flecks. Misses disappear
  // normally. The effect uses the crossing event and never guides the player.
  const flecks =
    r.kite && !reduced.matches
      ? new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial({ color: 0xffd246 }), 28)
      : null
  const speck = new T.Object3D()
  if (flecks) {
    flecks.frustumCulled = false
    scene.add(flecks)
  }
  let terrain, markers, section, clouds, groves
  function reset(state) {
    if (section === state.section) return
    if (terrain) {
      terrain.traverse((mesh) => {
        if (mesh.isInstancedMesh) mesh.dispose()
        if (mesh.isMesh || mesh.isSprite) {
          mesh.material.map?.dispose()
          mesh.material.dispose()
        }
      })
      scene.remove(terrain)
    }
    section = state.section
    terrain = landscape(scene, state)
    clouds = []
    groves = []
    terrain.traverse((obj) => {
      if (obj.isSprite) clouds.push(obj)
      if (obj.userData.start !== undefined) groves.push(obj)
    })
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
    }
    const portrait = camera.aspect < 0.8
    if (seascape) {
      const { position: pos, normal } = seascape.geometry.attributes
      for (let i = 0; i < pos.count; i++) {
        const a = pos.getX(i) * 1.47 + pos.getZ(i) * 0.8 + t * 1.7
        const b = pos.getZ(i) * 2.18 - t * 1.32
        pos.setY(i, 0.055 * sin(a) + 0.043 * cos(b))
        // Analytic slopes keep the reflected light aligned with both waves.
        normal.setXYZ(i, -0.055 * 1.47 * cos(a), 1, 0.043 * 2.18 * sin(b) - 0.055 * 0.8 * cos(a))
      }
      normal.needsUpdate = pos.needsUpdate = true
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
    if (flecks) {
      const f = (r.tick - r.last) / 65
      flecks.visible = r.passed > 0 && !r.miss && f >= 0 && f < 1
      if (flecks.visible) {
        const hoop = r.targets[r.passed - 1]
        for (let i = 0; i < flecks.count; i++) {
          const a = i * 2.4,
            distance = 3.5 + f * (1 + cos(i))
          speck.position.set(
            hoop.x + cos(a) * distance,
            hoop.y + 1.1 + sin(a) * distance - 0.7 * f * f,
            -hoop.s - f * (1 + sin(i)),
          )
          speck.rotation.z = a + f * 4
          speck.scale.set(0.065, 0.16, 0.065).multiplyScalar(1 - f)
          speck.updateMatrix()
          flecks.setMatrixAt(i, speck.matrix)
        }
        flecks.instanceMatrix.needsUpdate = true
      }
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
    // At 300 m the exponential fog is already opaque.
    for (const block of groves) block.visible = block.userData.start < r.s + 300
    for (const mist of clouds)
      mist.position.x = mist.userData.restX + 1.8 * sin(t * 0.19 + mist.position.z) * sway
    pilot?.pose(r.bank * 0.43, Math.min(1, r.y), t)
    sky.follow(t)
    renderer.render(scene, camera)
  }
  return { draw, reset }
}
