import * as T from 'three/webgpu'
import { cameraViewMatrix, length, max as high, positionView, smoothstep, uniform, uv, vec4 } from 'three/tsl'
import { keepSightline } from '../../forest.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { OBJECTS, height, slope } from './layout.js'
import { HZ } from './physics.js'

const { abs, atan, cos, sin, min, max, exp } = Math

// The Blender kit uses one named mesh for each detachable part. Join the
// intact assemblies once. An untouched row of tables costs a single draw.
export async function props(scene, options) {
  const { scene: kit } = await new GLTFLoader().loadAsync('/krasj.glb')
  return assembleProps(scene, options, kit)
}

export function assembleProps(scene, { mobile, tier, reduced }, kit) {
  const material = new T.MeshPhongNodeMaterial({
    vertexColors: true, shininess: 36, specular: 0x27252b,
  })
  // Keep flying surfaces off the skier's silhouette, including in close
  // replay angles. The fragments still cast their full moving shadows.
  const debris = material.clone()
  const rider = uniform(new T.Vector3())
  const eye = cameraViewMatrix.mul(vec4(rider, 1)).xyz
  const depth = positionView.z.negate()
  const distance = high(eye.z.negate(), 0.01)
  const radius = length(positionView.xy.sub(eye.xy.mul(depth.div(distance))))
  const along = smoothstep(distance.sub(0.53), distance.add(0.17), depth)
  const across = smoothstep(0.53, 1.04, radius.mul(distance.div(high(depth, 0.01))))
  keepSightline(debris, high(along, across).mul(smoothstep(0.65, 2.7, depth)))
  const pane = new T.MeshPhongNodeMaterial({
    vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false,
    side: T.DoubleSide, shininess: 88, specular: 0xadbcc4,
  })
  pane.forceSinglePass = true
  const batches = []
  function batch(kind, geometry, mat = material) {
    const count = kind ? OBJECTS.filter(o => o.kind === kind).length : OBJECTS.length
    const mesh = new T.InstancedMesh(geometry, mat, count)
    mesh.name = 'krasj-' + kind
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.castShadow = mesh.receiveShadow = mat === material || mat === debris
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    batches.push(mesh)
    return mesh
  }

  // A little diffuse occlusion around the foot makes the lighter shapes
  // read as grounded when the directional light is hidden by a roof.
  const shade = new T.MeshBasicNodeMaterial({ color: 0x192035, transparent: true, depthWrite: false })
  shade.opacityNode = smoothstep(0.11, 0.5, length(uv().sub(0.5))).oneMinus().mul(0.34)
  const shadows = batch(null, new T.PlaneGeometry().rotateX(-Math.PI / 2), shade)
  shadows.name = 'krasj-grounding'
  const models = new Map()
  for (const first of OBJECTS) {
    const { kind, w, h, d } = first
    if (models.has(kind)) continue
    const bounds = new T.Box3()
    const parts = []
    let glazing
    for (const { name, geometry } of kit.children) {
      if (!name.startsWith(kind + '_') || name === 'bell_plaque') continue
      geometry.computeBoundingBox()
      bounds.union(geometry.boundingBox)
      if (name === 'glass_pane') glazing = geometry
      else parts.push(geometry)
    }
    const center = bounds.getCenter(new T.Vector3())
    const size = bounds.getSize(new T.Vector3())
    for (const g of glazing ? [...parts, glazing] : parts) {
      g.translate(-center.x, -bounds.min.y, -center.z)
      g.scale(w / size.x, h / size.y, d / size.z)
    }
    const body = batch(kind, mergeGeometries(parts))
    const pieces = parts.map((g, i) => {
      const origin = g.boundingBox.getCenter(new T.Vector3())
      const half = g.boundingBox.getSize(new T.Vector3()).multiplyScalar(0.5)
      const mesh = batch(kind, g.center(), debris)
      mesh.name += '-fragment-' + i
      return { mesh, origin, half }
    })
    models.set(kind, { body, pieces, glass: glazing && batch(kind, glazing, pane) })
  }

  // A signed lateral impulse separates lids, cups and shutters. Both
  // ricochets are sampled from impact time so replay seeks need no history.
  const matrix = new T.Matrix4()
  const quaternion = new T.Quaternion()
  const euler = new T.Euler()
  const position = new T.Vector3()
  const unit = new T.Vector3(1, 1, 1)
  const placed = OBJECTS.map(o => {
    const pitch = atan(slope(o.s))
    quaternion.setFromAxisAngle(unit.set(1, 0, 0), pitch)
    const transform = new T.Matrix4().compose(position.set(o.x, o.base - 0.034, -o.s), quaternion, unit.setScalar(1))
    const shadow = new T.Matrix4().compose(position.set(o.x, o.base + 0.036, -o.s), quaternion, unit.set(o.w * 1.55, 1, o.d * 1.55))
    const { body, glass, pieces } = models.get(o.kind)
    const fragments = pieces.map(({ mesh, origin, half }, index) => {
      const seed = o.id * 71.2 + index * 59.3
      const start = origin.clone().applyMatrix4(transform)
      const side = abs(origin.x) > 0.12 ? Math.sign(origin.x) : (index + o.id) % 2 ? -1 : 1
      const slow = !!glass || half.y > 2
      const launch = slow ? 3 : 6 + 2 * sin(seed * 1.3)
      // Split the oversized frame and bell to opposite sides of the
      // finish. A slow roll straight back fills the chase camera.
      const scatter = side * (o.kind === 'bell' ? 13.5 : slow ? 7.3 : 6.6 + 2.5 * cos(seed))
      const forward = slow ? 0.22 : 0.49 + 0.17 * sin(seed)
      const spin = (slow ? 0.55 : 1) * (9 + 5 * cos(seed * 2.7))
      return { mesh, start, half, launch, scatter, forward, spin, side }
    })
    return { o, pitch, transform, shadow, body, glass, fragments }
  })

  const broken = new Array(placed.length)
  const far = mobile || !tier ? 92 : 131
  return (r, time, cam) => {
    for (const batch of batches) batch.count = 0
    broken.fill(null)
    for (const event of r.events) if (event.tick <= r.tick) broken[event.id] = event
    rider.value.set(r.x, r.y + 0.86, -r.s)
    const camera = cam.position
    const ds = -camera.z - r.s
    const dx = camera.x - r.x
    const invD = 1 / max(0.001, ds * ds + dx * dx)
    for (const { o, pitch, transform, shadow, body, glass, fragments } of placed) {
      if (o.s > r.s + far) break
      if (o.s < r.s - 39) continue
      const hit = broken[o.id]
      if (!hit) {
        if (o.s < min(r.s, -camera.z) - 3) continue
        // Cut away only if an intact prop is between the skier and lens.
        // A tall adjacent window should never hide the actual collision.
        const t = ((o.x - r.x) * dx + (o.s - r.s) * ds) * invD
        if (t > 0 && t < 1.25 && abs(o.x - r.x - t * dx) < o.w * 0.5 + 0.51 &&
            abs(o.s - r.s - t * ds) < o.d * 0.5 + 0.52 &&
            o.base + o.h > r.y + 0.45 + (camera.y - r.y - 0.45) * t) continue
        body.setMatrixAt(body.count++, transform)
        if (glass) glass.setMatrixAt(glass.count++, transform)
        else shadows.setMatrixAt(shadows.count++, shadow)
        continue
      }
      const age = max(0, time - hit.tick / HZ)
      const energy = reduced.matches ? 0.5 : hit.charged ? 1.15 : 1
      for (const { mesh, start, half, launch, scatter, forward, spin, side } of fragments) {
        const up = launch * energy
        const speed = min(hit.v * forward, 17) * energy
        const vx = (scatter + hit.vx * 0.17) * energy
        // Closed form in slope space. Slow as the pieces bite into powder.
        const rise = start.y - height(-start.z) - 0.68 * half.y
        const flight = (up + Math.sqrt(up * up + 40 * max(0, rise))) / 20
        const since = max(0, age - flight)
        const drift = min(age, flight) + (1 - exp(-5 * since)) * 0.16
        const x = start.x + vx * drift
        const s = -start.z + speed * drift
        if (s < min(r.s, -camera.z) - 3 || (camera.x - x) ** 2 + (camera.z + s) ** 2 < 1.6) continue
        const step = spin * drift * energy
        quaternion.setFromEuler(euler.set(pitch - step, side * step * 0.46, -side * step * 0.66))
        matrix.makeRotationFromQuaternion(quaternion)
        const m = matrix.elements
        const floor = (abs(m[1]) * half.x + abs(m[5]) * half.y + abs(m[9]) * half.z) * 0.68
        const travel = since > 0 ? max(0, (up * 0.39 * since - 10 * since * since))
          : rise + up * age - 10 * age * age
        const y = height(s) + floor + travel
        matrix.setPosition(x, y, -s)
        mesh.setMatrixAt(mesh.count++, matrix)
      }
    }
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
}
