import { toyFinish } from '../toy-finish.js'
import { applyToyReflection } from '../toy-reflection.js'
import * as T from 'three/webgpu'
import { Fn, attribute, varying, vec2, uniform, positionLocal } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bindFall, fallPose } from '../fall.js'
import { makeRig } from '../rig.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { jointNames } from './joints.js'
import { createSnow } from './riders-snow.js'
import { finishReaction, skiDepth, waterline } from './buoyancy.js'
import { drift } from './waves.js'

// One mould for the whole field. Bake the Blender stance once. Rotate about
// the ankle while skiing, then separate body and ski on impact.
const ankle = 0.162
const { sin, cos, min, max, abs, atan2, hypot, exp } = Math
const paint = new T.Color()
const temp = new T.Object3D()
const origin = new T.Vector3()
const offset = new T.Vector3()
const pitch = new T.Euler()
const pose = new T.Matrix4()
const scale = 1.09
const capacity = 12

function sharedGeometry(geometry, index = geometry.index) {
  const view = new T.BufferGeometry()
  view.setIndex(index)
  for (const [k, attr] of Object.entries(geometry.attributes)) view.setAttribute(k, attr)
  return view
}

// Coalesce nearby vertices on distant figures, sharing the original GLB's
// attributes. This only changes the index buffer and runs once at load.
function distant(geometry) {
  const { position } = geometry.attributes
  const cells = new Map()
  const indices = []
  function representative(i) {
    const x = Math.round(position.getX(i) * 31)
    const y = Math.round(position.getY(i) * 31)
    const z = Math.round(position.getZ(i) * 31)
    const key = x + 256 * (y + z * 256)
    if (!cells.has(key)) cells.set(key, i)
    return cells.get(key)
  }
  const a = geometry.index.array
  for (let i = 0; i < a.length; i += 3) {
    const u = representative(a[i]),
      v = representative(a[i + 1]),
      w = representative(a[i + 2])
    if (u !== v && v !== w && u !== w) indices.push(u, v, w)
  }
  return sharedGeometry(geometry, indices)
}

// The model and the fitted outfits survive course changes. Point every
// material at the current world's snapshot, including crash and far batches.
const raceSky = { value: null, snowNormal: uniform(new T.Vector3(0, 1, 0)) }
function enamel() {
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true })
  const finishAttr = attribute('finish', 'vec2')
  const vFinish = varying(vec2(), 'vFinish')
  material.positionNode = Fn(() => {
    vFinish.assign(finishAttr)
    return positionLocal
  })()
  material.roughnessNode = Fn(() => vFinish.x)()
  material.metalnessNode = Fn(() => vFinish.y)()
  applyToyReflection(material, raceSky)
  return material
}

function prepare(scene) {
  const batches = {}
  const bucket = (name, geometry, material, part) => {
    const batch = (batches[name] ??= { parts: [], material })
    batch.parts.push({ geometry, part })
  }
  const trim = enamel()
  scene.updateMatrixWorld(true)
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
    const mat = mesh.material
    const [roughness, metalness] = toyFinish(mesh.parent.name, mat)
    if (mat.map) {
      if (mat.name === 'Lacquer') {
        Object.assign(mat, { roughness, metalness })
        const nodeMat = new T.MeshStandardNodeMaterial()
        nodeMat.copy(mat)
        Object.assign(nodeMat, { roughness, metalness, map: mat.map })
        applyToyReflection(nodeMat, raceSky)
        mesh.material = nodeMat
        // continue with nodeMat below
        mat.map.anisotropy = 4
        bucket(mat.name, geo, nodeMat, mesh.parent.name)
        return
      }
      mat.map.anisotropy = 4
      bucket(mat.name, geo, mat, mesh.parent.name)
      return
    }
    geo.deleteAttribute('uv')
    geo.deleteAttribute('tangent')
    const dye = mat.name === 'Rubber'
    const tint = dye ? new T.Color(0xffffff) : mat.color
    if (mat.name === 'Aurora') tint.set(0xff800c)
    const colors = new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3)
    const finish = new T.BufferAttribute(new Uint8Array(colors.count * 2), 2, true)
    const ao = geo.attributes.color
    for (let i = 0; i < colors.count; i++) {
      finish.setXY(i, roughness, metalness)
      colors.setXYZ(i, tint.r * (ao?.getX(i) ?? 1), tint.g * (ao?.getY(i) ?? 1), tint.b * (ao?.getZ(i) ?? 1))
    }
    geo.setAttribute('color', colors)
    geo.setAttribute('finish', finish)
    const part = mesh.parent.name
    if (part === 'ski') bucket('ski', geo, trim, part)
    else if (part.startsWith('boot')) bucket('boots', geo, trim, part)
    else if (dye) bucket('suit', geo, trim, part)
    else bucket('stripes', geo, trim, part)
  })
  return { batches, articulated: bindRiders(scene, batches) }
}

// A pose is consumed immediately by setMatrixAt, so a single scratch rig
// suffices even when all 12 riders tumble. No simulation runs on the client.
function bindRiders(scene, batches) {
  const rig = makeRig(scene)
  rig.pose(0, 0, 0, 0)
  const rest = fallPose(rig)
  const points = Object.fromEntries(jointNames.map((name) => [name, new T.Vector3()]))
  const { draw } = bindFall(rig, rest, points)
  const transforms = Object.entries(rig.parts).map(([part, obj]) => ({
    part,
    obj,
    inverse: obj.matrixWorld.clone().invert(),
    draws: [],
  }))
  rig.root.scale.setScalar(scale)
  for (const [name, batch] of Object.entries(batches)) {
    batch.geometry = mergeGeometries(batch.parts.map((p) => p.geometry))
    // Rigid parts occupy contiguous spans of the merged buffers. The crash
    // batches share those buffers and materials with the skiing instances.
    let start = 0
    for (const { geometry, part } of batch.parts) {
      const limb = transforms.find((t) => t.part === part.replace('boot', 'shin'))
      const key = name === 'ski' || name === 'Lacquer' || name === 'Emblem' ? name : name + '.' + part
      if (!batches[key]) {
        const span = sharedGeometry(batch.geometry)
        span.setDrawRange(start, 0)
        batches[key] = { geometry: span, material: batch.material }
      }
      if (key !== name) batches[key].geometry.drawRange.count += geometry.index.count
      if (!limb.draws.includes(key)) limb.draws.push(key)
      start += geometry.index.count
    }
    if (name !== 'Lacquer')
      batches[name + 'Far'] = { geometry: distant(batch.geometry), material: batch.material }
    delete batch.parts
  }
  return function articulated(r, add) {
    for (let i = 0; i < jointNames.length; i++) {
      points[jointNames[i]].fromArray(r.joints, 3 * i).multiplyScalar(0.01 / scale)
    }
    draw()
    rig.root.position.set(r.x, r.y, -r.s)
    rig.root.updateMatrixWorld(true)
    for (const { obj, inverse, draws } of transforms) {
      pose.multiplyMatrices(obj.matrixWorld, inverse)
      for (const name of draws) add(name, pose, name.startsWith('suit') ? r.color : undefined)
    }
  }
}

// Reuse a bounded pool of rigs through room changes. Standard riders still
// use the shared instanced meshes. Load workshop assets only when needed.
function dress(createJumper, sky) {
  const rig = createJumper(
    {
      bounceTint: { value: new T.Color() },
      toySky: raceSky,
      weather: sky.weather,
    },
    { obstacles: [] },
  )
  const root = rig.root
  let fall, ski, key
  const points = Object.fromEntries(jointNames.map((key) => [key, new T.Vector3()]))
  function wear(look) {
    if (look === key) return
    key = look
    root.position.set(0, 0, 0)
    root.quaternion.identity()
    root.scale.setScalar(1)
    rig.setType(look.model, look.outfit)
    rig.pose()
    ski = rig.parts.ski
    fall = bindFall(rig, fallPose(rig), points)
    root.scale.setScalar(scale)
  }
  const inverse = new T.Matrix4()
  root.scale.setScalar(scale)
  function show(r, first = false) {
    rig.skiOnly(first)
    rig.setColor(r.color)
    root.visible = ski.visible = true
  }
  function tumble(r) {
    show(r)
    root.quaternion.identity()
    root.position.set(r.x, r.y, -r.s)
    for (let i = 0; i < jointNames.length; i++)
      points[jointNames[i]].fromArray(r.joints, i * 3).multiplyScalar(0.01 / scale)
    fall.draw()
  }
  function ride(r, time, racers, first) {
    show(r, first)
    root.position.copy(temp.position)
    root.quaternion.copy(temp.quaternion)
    if (r.finish == null) {
      rig.pose(r.lean - (r.snowRoll || 0) * 1.75, r.air * 1.6, time, r.shock ?? 0)
      return
    }
    rig.pose()
    ski.visible = waterPose(r, time, racers, true) !== false
    if (ski.visible) {
      root.updateMatrix()
      temp.updateMatrix()
      inverse
        .copy(root.matrix)
        .invert()
        .multiply(temp.matrix)
        .decompose(ski.position, ski.quaternion, ski.scale)
    }
  }
  return { root, wear, ride, tumble, snowContact: rig.snowContact }
}

const localLook = playableWardrobe()
const custom = localLook.outfit || localLook.model !== 'modern'
const pool = []
let model, factory, loading
export function loadWorkshop() {
  return loading ??= import('../jumper.js').then(m => { factory = m.createJumper })
}
export const ridersReady = Promise.all([
  new GLTFLoader().loadAsync('/hopper.glb').then(({ scene }) => {
    model = prepare(scene)
  }),
  custom && loadWorkshop(),
])

// Keep the finish camera on the clear side of the detached ski.
export function skiSide(r) {
  return r.id.charCodeAt(0) % 2 === 0 ? -1 : 1
}

// Closed-form damped response keeps immersion, breakup and recovery identical
// when watching a replay or jumping directly to a point in the finish clip.
function waterPose(r, time, racers, ski) {
  const t = max(0, time - r.finish / 1000)
  const power = min(1, (r.stats?.splash ?? 150) / 240)
  const side = skiSide(r)
  const spread = 1 - exp(-t * 1.6)
  const x = r.x + (ski ? side * 1.85 * spread : 0)
  const s = (r.finishS ?? r.s) + drift(r, t) + (ski ? 1.12 * spread : 0)
  const turn = side * (ski ? 1.6 : -0.78)
  const yaw = -atan2(r.vx, max(0.1, r.v)) * (1 - spread) + spread * (turn + 0.15 * sin(0.68 * time + x))
  if (ski) {
    // Shed forward speed and tip down as the blade turns edge-on.
    const depth = skiDepth(t, power)
    if (depth > 8) return false
    temp.position.set(x, -depth, -s)
    temp.rotation.set(
      r.tilt * (1 - spread) - 0.57 * spread,
      yaw,
      side * (1.15 * spread + 0.4 * exp(-1.6 * t) * sin(6 * t)),
      'YXZ',
    )
    return true
  } else {
    const sea = waterline(x, s, yaw, 0.75, 0.28, time, racers)
    const reaction = finishReaction(r, racers, t)
    const spin = r.fall ? ((r.spin || 0) * Math.PI) / 180 : 0
    const entry = r.tilt - spin
    // In the GLB the boot-to-helmet axis is already inclined by ~35°.
    // 2.01 rad leaves the helmet a little higher than the feet on the back.
    const rest = 2.01
    const delta = atan2(sin(entry - rest), cos(entry - rest))
    const settle = exp(-2.75 * t) * (cos(2.05 * t) + 1.32 * sin(2.05 * t))
    const heave = exp(-2.18 * t) * (0.8 * cos(2.88 * t) - (2.65 + 1.95 * power) * sin(2.88 * t))
    const roll = r.fall ? 0.8 * sin(spin * 0.65) + r.lean * 0.3 : -r.lean * 0.5
    temp.rotation.set(
      rest + delta * settle + sea.pitch * (1 - settle),
      yaw,
      sea.roll * (1 - settle) + roll * settle + side * (0.46 * exp(-1.45 * t) * sin(4.5 * t) + reaction.roll),
      'YXZ',
    )
    origin.set(0, 0.77, -0.43).applyQuaternion(temp.quaternion)
    temp.position.set(x, sea.height - 0.042 + heave + reaction.lift, -s).addScaledVector(origin, -scale)
  }
}

function poseRider(r, time, course, near, add, racers, dressed, first) {
  const { x, y, s, lean, air, vx, v, finish } = r
  const wet = finish != null
  if (!wet && r.joints?.length === jointNames.length * 3) {
    if (dressed) return dressed.tumble(r)
    model.articulated(r, add)
    return
  }
  temp.scale.setScalar(scale)
  if (wet) waterPose(r, time, racers, false)
  else {
    const yaw = r.yaw ?? atan2(vx, max(2, v))
    const edge = (r.roll ?? -lean * 0.16) + (r.snowRoll || 0) * 0.31
    const gradient =
      s === 0 || r.dropTilt != null ? Math.atan(course.height(x, 1) - course.height(x, 0)) * (r.dropTilt ?? 1) : r.tilt
    const sink = air > 0 ? 0 : min(0.065, 0.6 * (r.sink ?? 0))
    temp.rotation.set(gradient, -yaw, edge, 'YXZ')
    if (r.skim) {
      const sea = waterline(x, s, yaw, 0.85, 0.17, time, racers)
      temp.rotation.set(gradient + sea.pitch, -yaw, edge + sea.roll, 'YXZ')
      temp.position.set(x, y + sea.height, -s)
    } else temp.position.set(x, y + 0.03 - sink, -s)
  }
  if (dressed) return dressed.ride(r, time, racers, first)
  temp.updateMatrix()
  if (first) {
    add('Lacquer', temp.matrix)
    add('ski', temp.matrix)
    return
  }
  add(near ? 'boots' : 'bootsFar', temp.matrix)
  if (!wet) {
    const shock = min(1, max(0, r.shock ?? 0))
    pitch.set(-min(air * 1.6, 1) * 0.107 - shock * 0.125, 0, -(lean - (r.snowRoll || 0) * 1.75) * 0.38, 'ZXY')
    pose.makeRotationFromEuler(pitch)
    offset.set(0, ankle, 0).applyMatrix4(pose).negate()
    offset.y += ankle
    pose.setPosition(offset).premultiply(temp.matrix)
  } else pose.copy(temp.matrix)
  add(near ? 'suit' : 'suitFar', pose, r.color)
  add(near ? 'stripes' : 'stripesFar', pose)
  add(near ? 'Emblem' : 'EmblemFar', pose)

  if (wet) {
    if (!waterPose(r, time, racers, true)) return
    temp.updateMatrix()
  }
  add('Lacquer', temp.matrix)
  add(near ? 'ski' : 'skiFar', temp.matrix)
}

export function createRiders(scene, course, sky) {
  sky.toySky.capture()
  raceSky.value = sky.toySky.value
  const root = new T.Group()
  root.name = 'Fjordrush'
  scene.add(root)
  const snow = createSnow(root, course)
  const meshes = {}
  function add(name, matrix, color) {
    let mesh = meshes[name]
    if (!mesh) {
      const { geometry, material } = model.batches[name]
      mesh = meshes[name] = new T.InstancedMesh(geometry, material, capacity)
      mesh.count = 0
      mesh.name = name
      mesh.castShadow = name.startsWith('suit') || name === 'Lacquer'
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      root.add(mesh)
    }
    if (color != null) mesh.setColorAt(mesh.count, paint.set(color))
    mesh.setMatrixAt(mesh.count++, matrix)
  }

  const assigned = new Map()
  function update(riders, slides, time, focusId, ownId, looks, first = false) {
    if (!model) return
    for (const [id, dressed] of assigned) {
      dressed.root.visible = false
      if (id !== ownId && !looks?.[id]) {
        dressed.root.removeFromParent()
        pool.push(dressed)
        assigned.delete(id)
      }
    }
    for (const mesh of Object.values(meshes)) mesh.count = 0
    const focus = riders.find((r) => r.id === focusId) ?? riders[0]
    if (!focus) return
    // Split cameras share batches, so centre the local snow plane on the
    // current subject and sample across a ski length to soften small bumps.
    const { x, s } = focus
    const grade = (course.height(x, s + 1) - course.height(x, s - 1)) * 0.5
    raceSky.snowNormal.value.set(0, 1, grade).normalize()
    const visible = riders.filter((r) => !r.dnf && abs(r.s - focus.s) < 180)
    visible.sort((a, b) => hypot(a.x - focus.x, a.s - focus.s) - hypot(b.x - focus.x, b.s - focus.s))
    if (visible.length > capacity) visible.length = capacity
    for (let i = 0; i < visible.length; i++) {
      const r = visible[i]
      const near = i < 2 && hypot(r.x - focus.x, r.s - focus.s) < 12
      const look = r.id === ownId ? custom && localLook : looks?.[r.id]
      let dressed
      if (look && !loading) loadWorkshop().catch(() => {}) // fall back to a colored suit
      if (look && factory) {
        dressed = assigned.get(r.id)
        if (!dressed) {
          dressed = pool.pop() ?? dress(factory, sky)
          assigned.set(r.id, dressed)
          root.add(dressed.root)
        }
        dressed.wear(look)
      }
      poseRider(r, time, course, near, add, visible, dressed, first && r === focus)
      if (dressed) {
        const surface = r.s < course.length && course.surface(r.x, r.s)
        dressed.snowContact(r, time, course.height, r.shock, surface === 'snow' || surface === 'powder')
      }
    }
    for (const mesh of Object.values(meshes)) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    snow.update(visible, slides, time, focus)
  }
  function dispose() {
    if (raceSky.value === sky.toySky.value) raceSky.value = null
    for (const rig of assigned.values()) {
      rig.root.removeFromParent()
      pool.push(rig)
    }
    assigned.clear()
    root.removeFromParent()
    // Geometry, maps and paint are shared across all successive rounds.
    for (const mesh of Object.values(meshes)) mesh.dispose()
    snow.dispose()
  }
  return { update, dispose }
}
