import * as T from 'three/webgpu'
import { positionWorld, vec2, uniform, normalMap, vec3 } from 'three/tsl'
import { rng } from '../alpine.js'
import { forestKit } from '../forest.js'
import { VILLAGE_WIND } from '../cloth.js'
import { snowClump } from '../snow-clump.js'
import { calderaFinish } from '../gpu/caldera.js'
import { valueNoiseD } from '../gpu/noise.js'
import { pondCabins } from '../pond/arena.js'
import { makeIceMaterial } from '../rush/ice-material.js'
import { blocks as b, bridges, deliveryRadius } from './rounds.js'

const { sin, cos, abs, max, min, hypot } = Math
const { smoothstep } = T.MathUtils
const centre = 2.5 * b
const sides = [-1, 1]
const gap = (axis) => abs(axis - b * T.MathUtils.clamp(Math.round(axis / b), 0, 5))

// Distance to a legal street segment, including the dead ends along the
// river. The raised banks stop at intersections so the turns stay readable.
function roadDistance(x, z, river) {
  const dx = gap(x),
    dz = gap(z)
  const horizontal = hypot(dz, max(0, abs(x - centre) - centre))
  if (river && abs(z - centre) < b / 2)
    return min(horizontal, abs(x - bridges[0] * b), abs(x - bridges[1] * b))
  return min(horizontal, hypot(dx, max(0, abs(z - centre) - centre)))
}

export function streets(root, section) {
  const river = section === 1,
    ice = section === 2
  const ground = calderaFinish(
    new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86 }),
    'snow',
    { repeat: [4, 4], strength: 0.34, contrast: 0.42 },
  )
  const road = new T.Color(0xadc9e0)
  const snow = new T.Color(0xf0f5ff),
    tint = new T.Color()
  if (ice) {
    // The same cracked layer and frost rim as the Fjordrush shelf. The
    // snow mesh rises through it on either side of the packed trail.
    const sheet = new T.PlaneGeometry(130, 130, 130, 130)
      .rotateX(-Math.PI / 2)
      .translate(centre, 0.04, centre)
    const p = sheet.attributes.position
    const rim = new T.Float32BufferAttribute(new Float32Array(p.count), 1)
    for (let i = 0; i < p.count; i++) rim.setX(i, max(0, 3 - roadDistance(p.getX(i), p.getZ(i), false)))
    sheet.setAttribute('rim', rim)
    const lane = new T.Mesh(sheet, makeIceMaterial())
    lane.receiveShadow = true
    root.add(lane)
  }
  // Continue the field past the last houses on wide landscape screens.
  // Also cover subpixel cracks at the coarse outer tile boundaries.
  const field = new T.PlaneGeometry(380, river ? 182 : 380).rotateX(-Math.PI / 2)
  const powder = new T.MeshLambertMaterial({ color: 0xe5f0ff })
  for (const offset of river ? [-99, 99] : [0]) {
    const extension = new T.Mesh(field, powder)
    extension.position.set(centre, -0.48, centre + offset)
    extension.receiveShadow = true
    root.add(extension)
  }
  // Repeated street tiles keep the complete grid out of the shadow pass
  // and limit the fine snow mesh to the blocks visible to the player.
  for (let row = -2; row < 7; row++)
    for (let col = -2; col < 7; col++) {
      const detail = row < -1 || col < -1 || row > 5 || col > 5 ? 12 : 48
      const geo = new T.PlaneGeometry(b, b, detail, detail).rotateX(-Math.PI / 2)
      const pos = geo.attributes.position
      const colors = new T.Float32BufferAttribute(new Float32Array(pos.count * 3), 3)
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + (col + 0.5) * b,
          z = pos.getZ(i) + (row + 0.5) * b
        const dist = roadDistance(x, z, river)
        const fold = sin(x * 0.66 + z * 0.24) + cos(z * 0.76 - x * 0.3) + sin(1.7 * z + 1.14 * x) * 0.42
        const verge = smoothstep(dist + 0.11 * fold, 2.65, 3.85)
        const berm = verge * (1 - smoothstep(dist, 3.8, 6))
        // Leave a level apron for the entire delivery ring, even on the
        // riverbank. Side streets end here unless there is a bridge.
        const bank = smoothstep(hypot(gap(x), gap(z)), deliveryRadius + 0.42, deliveryRadius + 1.28)
        let y = bank * (verge * (0.3 + 0.09 * fold) + berm * (0.38 + 0.07 * fold))
        if (river) y -= bank * 1.75 * (1 - smoothstep(abs(z - centre) + 0.23 * fold, 7.6, 9.25))
        pos.setY(i, y)
        tint
          .copy(road)
          .lerp(snow, verge)
          .multiplyScalar(1 + 0.036 * fold - 0.1 * berm)
        colors.setXYZ(i, tint.r, tint.g, tint.b)
      }
      geo.setAttribute('color', colors)
      geo.computeVertexNormals()
      const mesh = new T.Mesh(geo, ground)
      mesh.position.set((col + 0.5) * b, 0, (row + 0.5) * b)
      mesh.receiveShadow = true
      root.add(mesh)
    }
}

export function villageSnow(root, section, scenery, mobile) {
  const random = rng(426 + section)
  const river = section === 1
  const kit = forestKit(mobile, {}, undefined, VILLAGE_WIND)
  const crown = kit.fir(false, true)
  const snow = snowClump(2)
  const frost = new T.MeshLambertMaterial({ color: 0xe6efff })
  const house = new T.MeshLambertMaterial({ vertexColors: true })
  const cabin = scenery.getObjectByName('Hytte').geometry
  const shed = scenery.getObjectByName('Naust').geometry
  const beam = new T.BoxGeometry()
  const timber = calderaFinish(new T.MeshStandardNodeMaterial(), 'cedar', { repeat: [1.4, 0.4] })
  const temp = new T.Object3D(),
    batches = new Map()
  function put(geometry, material, x, y, z, w, h, d, angle = 0, color = 0xffffff) {
    const key = geometry.id + ':' + Math.floor(x / 48) + ':' + Math.floor(z / 48)
    if (!batches.has(key)) batches.set(key, { geometry, material, items: [] })
    temp.position.set(x, y, z)
    temp.scale.set(w, h, d)
    temp.rotation.y = angle
    temp.updateMatrix()
    batches.get(key).items.push([temp.matrix.clone(), new T.Color(color)])
  }
  function fir(x, z, h) {
    const yaw = random() * 6
    put(crown, kit.leaves, x, 0, z, h, h, h, yaw)
    put(kit.trunk, kit.wood, x, 0, z, h, h, h, yaw)
    put(snow, frost, x, 0, z, h * 0.26, 0.85, h * 0.24, yaw)
  }
  const sites = []
  for (let i = -1; i <= 5; i++)
    for (let j = -1; j <= 5; j++) {
      if (river && j === 2) continue
      const x = (i + 0.5) * b,
        z = (j + 0.5) * b
      const style = Math.floor(random() * 5)
      const w = 1.55 + 0.36 * random()
      if (style === 0 || style === 1) sites.push([x, -z, Math.floor(random() * 5), 0])
      else put(style === 2 ? shed : cabin, house, x, 0.19, z, w, w, w, style === 3 ? 0.14 : -0.04)
      for (const d of sides) {
        fir(x + d * 6.3, z - 4.7 + random() * 2, 4.7 + random() * 4)
        put(snow, frost, x + 4 * d, 0, z + 5.5, 2.25, 0.84, 1.46, random())
        if (random() < 0.52) fir(x + d * 6.3, z + 4.5, 3.5 + random() * 2.8)
        // Low split rails, with a gap for the path to the front door.
        const rail = x + d * 4.55
        for (const e of sides)
          put(beam, timber, rail + e * 2.08, 0.65, z + 6.65, 0.21, 1.38, 0.21, 0, 0x7e4631)
        for (const h of [0.64, 1.09]) put(beam, timber, rail, h, z + 6.65, 4.65, 0.19, 0.13, 0, 0xb7653b)
        put(beam, timber, rail, 1.23, z + 6.65, 4.65, 0.1, 0.2)
      }
    }
  pondCabins(root, sites)
  for (const d of sides)
    for (let i = 0; i < 50; i++) {
      const edge = centre + d * (centre + 20 + random() * 13)
      const along = -20 + random() * 160
      if (!river || abs(along - centre) > 10) fir(edge, along, 6 + random() * 6)
      fir(along, edge, 6 + random() * 6)
    }
  if (river)
    for (const col of bridges) {
      const x = col * b
      for (let n = 0; n < 24; n++)
        put(beam, timber, x, 0.09, 50.8 + 0.8 * n, 6.3, 0.24, 0.77, 0, n % 2 ? 0xbc7952 : 0xce9160)
      for (const d of sides) {
        const a = x + d * 3.09
        for (let n = -3; n <= 3; n++) {
          put(beam, timber, a, 0, centre + n * 3, 0.42, 3.4, 0.42, 0, 0x723124)
          put(beam, timber, a, 1.76, centre + n * 3, 0.5, 0.17, 0.5)
        }
        for (const h of [0.78, 1.44]) put(beam, timber, a, h, centre, 0.24, 0.24, 19.2, 0, 0xab3823)
        put(beam, timber, a, 1.63, centre, 0.32, 0.16, 19.2)
      }
    }
  for (const { geometry, material, items } of batches.values()) {
    const mesh = new T.InstancedMesh(geometry, material, items.length)
    if (geometry === crown) mesh.customDepthMaterial = kit.depth
    items.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix)
      if (geometry === beam) mesh.setColorAt(i, color)
    })
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
  }
  const clock = uniform(0)
  if (river) {
    const water = new T.MeshPhongNodeMaterial({ color: 0x338ba5, shininess: 68, specular: 0x659eb9 })
    const flow = positionWorld.xz.sub(vec2(clock.mul(1.25), 0))
    const wave = valueNoiseD(flow.mul(vec2(0.8, 2.7))).yz.add(valueNoiseD(flow.mul(4).sub(clock)).yz.mul(0.4))
    water.normalNode = normalMap(vec3(wave.mul(0.16).add(0.5), 1))
    const surface = new T.Mesh(new T.PlaneGeometry(230, 18).rotateX(-Math.PI / 2), water)
    surface.position.set(centre, -0.47, centre)
    surface.receiveShadow = true
    root.add(surface)
  }
  streets(root, section)
  return (time) => {
    kit.time.value = clock.value = time
  }
}
