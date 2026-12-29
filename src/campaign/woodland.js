import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { makePisteMaterial } from '../alpine-materials.js'
import { trackRows, SKI_EDGE } from '../track-rows.js'
import { forestKit } from '../forest.js'
import { PARK_WIND } from '../cloth.js'
import { snowfall } from '../gi/snowfall.js'
import { calderaFinish } from '../gpu/caldera.js'

// The alpine surface on a continuous ribbon, with no deformable jump pit.
export function trailSnow(uniforms) {
  const rows = trackRows(84)
  const contact = uniform(new T.Vector4())
  const bedMap = new T.DataTexture(new Uint8Array(2), 1, 1, T.RGFormat)
  bedMap.needsUpdate = true
  const material = makePisteMaterial({
    skyUniforms: uniforms,
    contactPoint: contact,
    trackRows: rows,
    bedMap,
    bedOrigin: uniform(new T.Vector3()),
    jump: false,
    free: true,
    endless: false,
    gateX: 0,
  })
  let lastX = 0,
    lastS = 0,
    airborne = false
  function carve(x, s, yaw, air) {
    if (s < lastS) {
      rows.reset()
      lastX = lastS = 0
      airborne = false
    }
    contact.value.set(x, -s, yaw, 1 / (1 + air * 1.7))
    if (s === lastS) return
    const slope = (x - lastX) / (s - lastS)
    // Never draw a groove through a jump. Interpolate missed rows along
    // the actual traverse and keep the shovel at the current contact.
    if (!air && !airborne) {
      const load = Math.min(1, Math.abs(slope) * 2)
      for (let k = Math.ceil(lastS / rows.spacing); k <= Math.ceil(s / rows.spacing); k++) {
        rows.write(k, {
          x: x + (k * rows.spacing - s) * slope,
          slope,
          half: SKI_EDGE,
          depth: 0.065,
          edge: load * 0.04,
          left: 0.035 + Math.max(0, slope) * 0.06,
          right: 0.035 + Math.max(0, -slope) * 0.06,
          hard: 0.24,
          deep: 0.14,
          skid: load * 0.28,
        })
      }
      rows.head.value = s
    }
    lastS = s
    lastX = x
    airborne = air > 0
  }
  return { material, carve }
}

// Group the park's wind-driven spruces and snow-capped boulders by
// distance. Hide the far blocks once the course fog is opaque.
export function woodland(scene, mobile, night) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const kit = forestKit(mobile, {}, undefined, PARK_WIND)
  const crown = kit.fir(false, true)
  const rock = kit.rock(true)
  const storm = new T.Group()
  scene.add(storm)
  const flakes = snowfall(storm, { snow: night, wind: PARK_WIND, mobile, tier: 1, reduced })
  const blocks = new Map()
  const temp = new T.Object3D()
  const meshes = []
  function add(shape, material, depth, x, y, s, w, h, d, angle) {
    const start = Math.floor(s / 52) * 52
    const key = shape.id + ':' + start
    if (!blocks.has(key)) blocks.set(key, { start, shape, material, depth, matrices: [] })
    temp.position.set(x, y, -s)
    temp.rotation.y = angle
    temp.scale.set(w, h, d)
    temp.updateMatrix()
    blocks.get(key).matrices.push(temp.matrix.clone())
  }
  function tree(x, y, s, h) {
    add(crown, kit.leaves, kit.depth, x, y, s, h * 0.88, h, h * 0.88, s)
    add(kit.trunk, kit.wood, null, x, y, s, h, h, h, s)
  }
  function stone(x, y, s, w) {
    add(rock, kit.granite, kit.rockDepth, x, y, s, w, w * 0.93, w * 1.32, s)
  }
  function finish() {
    for (const { start, shape, material, depth, matrices } of blocks.values()) {
      const mesh = new T.InstancedMesh(shape, material, matrices.length)
      if (depth) mesh.customDepthMaterial = depth
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
      mesh.castShadow = mesh.receiveShadow = true
      scene.add(mesh)
      meshes.push({ start, mesh })
    }
    blocks.clear()
    return (s, t, section) => {
      for (const { start, mesh } of meshes) mesh.visible = start < s + (night ? 141 : 241) && start > s - 90
      kit.time.value = reduced.matches ? 0 : t
      storm.visible = section === 4
      if (storm.visible) flakes?.update(t)
    }
  }
  return { tree, stone, finish, rock, kit }
}

// Hytta's hurricane lamp has a separate glass chimney and metal basket.
// Batch the seven metal pieces together and leave the wick self-lit.
export function lanternGate(scene, hearth, batch) {
  const pieces = []
  let chimney
  hearth.scene.traverse((part) => {
    if (!part.isMesh || !part.name.startsWith('lantern__')) return
    if (part.name === 'lantern__glow') chimney = part.geometry
    else pieces.push(part.geometry)
  })
  const metal = batch(scene, mergeGeometries(pieces), 16, new T.MeshPhongNodeMaterial({ shininess: 46 }))
  const light = batch(scene, chimney, 16, new T.MeshBasicNodeMaterial())
  const wood = new T.MeshPhongNodeMaterial()
  calderaFinish(wood, 'cedar', { repeat: [1.3, 0.8], contrast: 0.98 })
  const beam = batch(scene, new T.CylinderGeometry(0.49, 0.5, 1, 16), 96, wood)
  const cap = batch(scene, new T.CylinderGeometry(0.49, 0.5, 1, 12), 96)
  const lights = [-1, 1].map(() => new T.PointLight(0xff9e42, 0, 11))
  scene.add(...lights)
  function post(a, y, z, side, distance) {
    beam(0x9e502c, a, y + 1.27, z, 0.37, 2.91, 0.37)
    cap(0x20263a, a, y + 0.42, z, 0.43, 0.54, 0.43)
    cap(0xb66b26, a, y + 2.45, z, 0.49, 0.16, 0.49)
    cap(0x263549, a, y + 2.63, z, 0.99, 0.17, 0.99)
    cap(0xe2edff, a, y + 2.74, z, 0.96, 0.1, 0.96)
    metal(0xad5821, a, y + 2.74, z, 2.6, 2.6, 2.6)
    light(0xffedab, a, y + 2.74, z, 2.6, 2.6, 2.6)
    if (Math.abs(distance) < 13) {
      const lamp = lights[side < 0 ? 0 : 1]
      lamp.position.set(a, y + 3.43, z + 0.36)
      lamp.intensity = 22 * (1 - T.MathUtils.smoothstep(Math.abs(distance), 6, 13))
    }
  }
  function obstacle(x, h, z, w, jump) {
    const diameter = jump ? 0.66 : 0.48
    beam(0xa95528, x, h, z, diameter, w * 2, diameter, Math.PI / 2)
    cap(0xe9f3ff, x, h + diameter * 0.4, z, diameter * 0.77, w * 2, diameter * 0.64, Math.PI / 2)
    for (const side of [-1, 1])
      for (let i = 0; i < 3; i++)
        cap(
          0x5d3020,
          x + side * (w - 0.25 - i * 0.1),
          h,
          z,
          diameter * 1.16,
          0.084,
          diameter * 1.16,
          Math.PI / 2,
        )
  }
  return { post, obstacle, lights, batches: [metal, light, beam, cap] }
}
