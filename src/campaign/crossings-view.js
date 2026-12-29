import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createRenderHost } from '../core/render-host.js'
import { calderaReady } from '../gpu/caldera.js'
import { pondCabins } from '../pond/arena.js'
import { envelope } from './parcel.js'
import { postalFinish } from './finish.js'
import { pennants } from './pennants.js'
import { assets } from '../core/assets.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { daylight, valley } from './valley.js'
import { altitude, centre, channelRadius, harbour } from './crossings.js'

const { sin, cos, PI } = Math
const navy = 0x19324c,
  red = 0xdc3b27,
  cream = 0xfff2ca,
  yellow = 0xffb528
const paints = new Map()
const cube = new T.BoxGeometry(),
  cone = new T.ConeGeometry(1, 1, 8),
  pole = new T.CylinderGeometry(1, 1, 1, 16),
  gallery = new T.TorusGeometry(1.92, 0.055, 5, 24)
function part(root, shape, tint, x, y, z, w = 1, h = 1, d = 1) {
  if (!paints.has(tint))
    paints.set(
      tint,
      new T.MeshStandardMaterial({
        color: tint,
        roughness: 0.74,
        side: T.DoubleSide,
      }),
    )
  const obj = new T.Mesh(shape, paints.get(tint))
  root.add(obj)
  obj.position.set(x, y, z)
  obj.scale.set(w, h, d)
  return obj
}
const box = (root, ...args) => part(root, cube, ...args)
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
function beacon(root, x, y, z) {
  part(root, pole, navy, x, y + 0.15, z, 1.84, 0.59, 1.84)
  part(root, pole, cream, x, y + 3, z, 1.65, 6, 1.65)
  box(root, navy, x, y + 1.38, z + 1.62, 0.88, 1.9, 0.14)
  box(root, red, x, y + 1.35, z + 1.7, 0.68, 1.77, 0.08)
  box(root, navy, x, y + 5.03, z + 1.62, 0.6, 0.83, 0.11)
  box(root, yellow, x, y + 5.03, z + 1.69, 0.39, 0.64, 0.06)
  part(root, pole, red, x, y + 3.5, z, 1.68, 1.45, 1.68)
  part(root, pole, navy, x, y + 6, z, 2.1, 0.38, 2.1)
  part(root, pole, yellow, x, y + 6.9, z, 1.19, 1.55, 1.19)
  part(root, cone, red, x, y + 8.3, z, 1.9, 1.5, 1.9)
  part(root, pole, navy, x, y + 7.68, z, 1.87, 0.17, 1.87)
  part(root, pole, navy, x, y + 9.25, z, 0.081, 1.44, 0.081)
  part(root, gallery, navy, x, y + 6.94, z).rotation.x = PI / 2
  for (let i = 0; i < 12; i++) {
    const a = (i * PI) / 6
    part(root, pole, navy, x + 1.92 * cos(a), y + 6.53, z + 1.92 * sin(a), 0.044, 0.83, 0.044)
    if (i % 2 === 0) part(root, pole, navy, x + 1.2 * cos(a), y + 6.92, z + 1.2 * sin(a), 0.085, 1.6, 0.085)
  }
}
function dock(root, x, z, w = 9) {
  for (let i = 0; i < 11; i++) box(root, i % 2 ? 0xc89768 : 0xb78158, x, 0.43, z - i * 0.48, w, 0.28, 0.45)
  for (const side of [-1, 1])
    for (const end of [0, -4.8]) {
      part(root, pole, navy, x + side * (w * 0.5 - 0.25), 0.5, z + end, 0.25, 2, 0.25)
      part(root, pole, cream, x + side * (w * 0.5 - 0.25), 1.45, z + end, 0.29, 0.38, 0.29)
    }
}
// Set the runway markers beyond the whole wing in the chase view.
const landingMarkers = (r) => (r.kite ? { z: -r.length - 11, height: 3.3 } : { z: -r.length - 3, height: 6 })
function landscape(scene, r, water) {
  const sites = []
  const root = group(scene)
  const hills = valley(r, (x, y, z, tint) => {
    if (r.kite) {
      sites.push([x, -z, tint, y])
      box(root, 0x514948, x, y - 2.48, z, 6.89, 4.1, 7.89)
      return
    }
    // The pond cabin door is 4.1 m from its centre and its sill is 7 cm
    // above the floor. Seat it on the planks, facing the navigable channel.
    const side = Math.sign(x)
    sites.push([x, -z, tint, y, -side * PI / 2])
    box(root, 0x514948, x, -0.32, z, 8.12, 1.12, 7.12)
    dock(root, x - side * 5.7, z + 2.4, 3.6)
  })
  if (!r.kite) {
    for (const rock of r.rocks) {
      const { x, s } = rock
      if (Math.abs(x) > 7 && s % 3 < 1) beacon(root, x, 1.8, -s)
    }
    for (const p of r.ports) {
      dock(root, harbour.width + 1, -p, 6)
      beacon(root, harbour.width + 1.4, 0.55, -p - 3)
      for (const side of [-1, 1])
        for (const dist of [0, harbour.length]) {
          const x = side * harbour.width
          part(root, pole, cream, x, 0.62, -p + dist, 0.12, 2, 0.12)
          box(root, navy, x, 2.5, -p + dist, 3.6, 1.8, 0.2)
        }
    }
  }
  if (r.land) {
    if (!r.kite) {
      dock(root, 0, -r.length - 3, 13)
      part(root, pole, 0x514948, 9, 0, -r.length - 5, 2.62, 1.32, 2.62)
      beacon(root, 9, 0.6, -r.length - 5)
      sites.push([0, r.length + 8, 0, 0.5])
    } else {
      for (let i = 0; i < 19; i++) box(root, i % 2 ? red : cream, 0, 0.006, -r.length + i * 2, 7, 0.008, 0.68)
      // Keep the run-out and the sightline between the flags open.
      sites.push([-15, r.length + 22, 3, 0], [17, r.length + 26, 1, 0])
    }
    const { z, height } = landingMarkers(r)
    for (const side of [-1, 1]) part(root, pole, navy, side * 3.8, height * 0.5, z, 0.13, height, 0.13)
  }
  batch(root)
  if (!r.land) {
    // Free finishes allow the entire ±14 m. Keep both the hull and the
    // full wingspan clear of the supports, even at the edge of the valley.
    const finish = r.kite
      ? postalFinish(root, 21.5, altitude(r.length, false) + 5.8)
      : postalFinish(root, 18.5, 5.2)
    finish.position.z = -r.length - (r.kite ? 3.5 : 3)
  }
  pondCabins(root, sites)
  water?.skerries(root, r.rocks)
  water?.speedBoards(root, r.ports)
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
  const boat = await assets.model('/fjellposten/mailboat.glb', {
    priority: 'high',
  })
  body.add(boat.scene.clone())
  body.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = obj.receiveShadow = true
  })
  return { body }
}
const ring = new T.TorusGeometry(3.5, 0.21, 12, 64)
const highlight = mergeGeometries(
  Array.from({ length: 8 }, (_, i) => new T.TorusGeometry(3.5, 0.229, 10, 5, 0.19).rotateZ((i * PI) / 4)),
)
const edge = new T.RingGeometry(3.21, 3.79, 72)
const trim = new T.TorusGeometry(3.5, 0.047, 6, 80)
const vortex = new T.TorusGeometry(3.15, 0.06, 6, 34, 4.2)
const halo = new T.TorusGeometry(channelRadius, 0.052, 6, 40)
function marker(parent, r, water, mail) {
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
    water.parcel(obj)
    const label = mail.clone()
    label.scale.setScalar(0.54)
    label.position.set(0, 0.67, 0.78)
    obj.add(label)
    part(obj, halo, yellow, 0, 0.23, 0).rotation.x = -PI / 2
    const pointer = part(obj, cone, 0xffc019, 0, 2.5, 0, 0.51, 0.87, 0.5)
    pointer.rotation.x = PI
    pointer.material.emissive.setHex(0x9c4400)
    obj.userData.pointer = pointer
    obj.userData.leader = part(obj, pole, 0xffc019, 0, 0, 0, 0.026, 1, 0.026)
  } else
    for (const side of [-1, 1]) {
      const x = side * channelRadius
      water.buoy(obj, x, side)
    }
  return obj
}
export async function build(canvas, r) {
  const host = await createRenderHost(canvas, {
    tier: 1,
    mobile: innerWidth < 760,
    antialias: true,
  })
  const { renderer } = host
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(56, 1, 0.14, 5800)
  host.viewport(camera)
  let aspect
  const sky = daylight(renderer, scene, camera, r)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const [{ body: rider, pilot }, channel] = await Promise.all([
    courier(scene, r.kite, sky.uniforms),
    r.kite ? null : import('./channel-view.js'),
    calderaReady('cedar', 'snow', 'linen', ...(r.kite ? [] : ['pebbles', 'basalt'])),
  ])
  const flags = pennants(scene, 1)
  const mail = r.kite ? null : envelope()
  const water = channel?.channelWater(scene, renderer, camera, sky)
  // Reuse the glider’s gold flecks as the boat collects a floating parcel.
  const flecks =
    (r.kite || r.section) && !reduced.matches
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
        mesh.customDepthMaterial?.dispose()
        if (mesh.geometry && ![cube, cone, pole, gallery].includes(mesh.geometry)) mesh.geometry.dispose()
        if (mesh.isMesh || mesh.isSprite) {
          mesh.material.map?.dispose()
          mesh.material.dispose()
        }
      })
      scene.remove(terrain)
    }
    section = state.section
    terrain = landscape(scene, state, water)
    clouds = []
    groves = []
    terrain.traverse((obj) => {
      if (obj.isSprite) clouds.push(obj)
      if (obj.userData.start !== undefined) groves.push(obj)
    })
    for (const m of markers ?? []) scene.remove(m)
    markers = state.targets.map(() => marker(scene, state, water, mail))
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
    // On a phone follow the outside of a bank. The lens still points
    // back across the valley, keeping both wingtips and the next hoop in view.
    const x = r.x * (portrait ? (kite ? 1.22 : 0.9) : 0.76)
    const boatEye = portrait ? 10.4 : 6
    const boatDistance = portrait ? 16 : 9
    // Scores use the launch origin. At that instant the bow (2.69 m
    // forward) should just touch the crate's near face (0.81 m deep).
    const pickup = !kite && r.section ? 3.5 : 0
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i],
        p = r.targets[i]
      // Buoys stay anchored as the stern passes between them. Leave
      // missed parcels in the water after their pickup window closes.
      const passed = i === r.passed - 1
      const astern = !kite && passed && (!r.section || r.miss) && r.s - p.s - pickup < boatDistance
      m.visible = astern || (i >= r.passed && i < r.passed + 4)
      if (!m.visible) continue
      m.position.set(centre(r, p), p.y + (kite ? 1.1 : 0.09 * sin(t * 3 + i)), -p.s - pickup)
      const pointer = m.userData.pointer
      if (pointer) {
        pointer.visible = !astern
        if (astern) {
          m.userData.leader.visible = false
          continue
        }
        // Keep the tag on the parcel's bearing as it passes behind the
        // cabin. The ray from the camera clears the 3.84 m mast by 0.9 m.
        const distance = (p.s + pickup - r.s) / boatDistance
        const clearance = 4.74 - (boatEye - 4.74) * distance
        const across = x + (m.position.x - x) / (1 + distance) - r.x
        const hidden = 1 - T.MathUtils.smoothstep(Math.abs(across), 0.98, 2.3)
        const rise = hidden * Math.max(0, clearance - m.position.y - 2.5)
        pointer.position.y = 2.5 + rise
        // A fine stem connects the lifted tag to this crate, even when
        // another pickup lines up behind it in the chase view.
        const leader = m.userData.leader
        leader.visible = rise > 0
        leader.scale.y = rise
        leader.position.y = 2.05 + rise * 0.5
      } else if (!kite) m.rotation.z = 0.07 * sin(t * 2 + i)
    }
    if (flecks) {
      const f = (r.tick - r.last) / 65
      flecks.visible = r.passed > 0 && !r.miss && f >= 0 && f < 1
      if (flecks.visible) {
        const target = r.targets[r.passed - 1]
        const cx = centre(r, target)
        for (let i = 0; i < flecks.count; i++) {
          const a = i * 2.4,
            distance = (kite ? 3.5 : channelRadius) + f * (1 + cos(i))
          speck.position.set(
            cx + cos(a) * distance,
            kite ? target.y + 1.1 + sin(a) * distance - 0.7 * f * f : 0.24 + f * (3.4 + cos(i) - 3.3 * f),
            -target.s - pickup - (kite ? f * (1 + sin(i)) : sin(a) * distance),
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
    // Set the skis flat during the last part of a controlled flare. The
    // pitch of a descending wing would bury the ski tips before touchdown.
    const tilt = kite && r.land && r.brake ? T.MathUtils.smoothstep(r.y, 0, 0.38) : 1
    rider.rotation.set(
      kite ? tilt * Math.atan2(r.vy, r.v) : 0.045 * sin(3 * t) * sway,
      -Math.atan2(r.vx, r.v) * 0.53,
      -r.bank * (kite ? 0.48 * tilt : 0.13),
      'YXZ',
    )
    camera.position.set(
      x,
      r.y + (kite ? (portrait ? 12.3 : 6.8) : boatEye),
      -r.s + (kite ? (portrait ? 22 : 12) : boatDistance),
    )
    camera.lookAt(portrait ? x * 0.48 : x, r.y - (kite ? 1 : 2), -r.s - (kite ? 18 : 14))
    // At 300 m the exponential fog is already opaque.
    for (const block of groves) block.visible = block.userData.start < r.s + 300
    for (const mist of clouds)
      mist.position.x = mist.userData.restX + 1.8 * sin(t * 0.19 + mist.position.z) * sway
    pilot?.pose(r.bank * 0.43, Math.min(1, r.y), t)
    if (r.land && r.length - r.s < 150) {
      const { z, height } = landingMarkers(r)
      for (const side of [-1, 1]) flags.place(side * 3.8, height - 0.82, z, side, t)
    }
    flags.finish()
    sky.follow(t)
    if (water) water.draw(r, t)
    else renderer.render(scene, camera)
  }
  return { draw, reset }
}
