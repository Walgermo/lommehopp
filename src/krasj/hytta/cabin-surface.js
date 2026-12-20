import * as T from 'three/webgpu'
import { attribute, materialColor, mix, normalMap, texture, uv, vec2, vec3 } from 'three/tsl'
import { rng } from '../../alpine.js'
import { roomProbe } from '../../gpu/room-probe.js'

// Install after the one-time capture so no shader can read back its
// own render target. All the table batches share one physical material.
export function bindCabinProbe(scene, origin, glass) {
  const hall = new T.Box3(new T.Vector3(-10, -0.06, -50), new T.Vector3(10, 8.7, -18))
  const probe = roomProbe(scene.environment, origin, hall)
  scene.userData.roomProbe = probe
  const seen = new Set()
  for (const mesh of scene.children) {
    const material = mesh.material
    if (!material?.isMeshStandardNodeMaterial || seen.has(material)) continue
    if (!mesh.geometry.hasAttribute('firstPart') && mesh.name !== 'Hytta · floor') continue
    seen.add(material)
    // Scene environment intensity is 0.3. A clear bowl needs almost
    // the full probe in the specular lobe, without whitening its body.
    material.envNode = probe.environment(material.transparent ? 3.2 : 1.82)
    material.needsUpdate = true
  }
  glass?.bindProbe(probe)
}

function tile(data, size) {
  const map = new T.DataTexture(new Uint8Array(data.buffer), size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 2
  map.needsUpdate = true
  return map
}

// The timber scans resolve knots but the toy can be only centimetres from
// the floor. Bake the finer pores, fibres and marks in the oil finish into
// one repeating tile. RG holds slopes, B roughness variation, A absorption.
function oiledGrain() {
  const size = 256
  const random = rng(4270)
  const height = new Float32Array(size * size)
  const at = (x, y) => (x & 255) + size * (y & 255)
  const data = new Uint8ClampedArray(size * size * 4)
  const wave = Array.from({ length: size }, (_, i) => Math.sin((i * Math.PI) / 128))
  for (let y = 0; y < size; y++) {
    const fibre = (random() - 0.5) * 0.45
    const phase = Math.floor(random() * size)
    for (let x = 0; x < size; x++) {
      const curl = Math.round(1.6 * wave[x] + wave[(2 * x + y) & 255])
      const i = at(x, y + curl)
      height[i] = fibre * (1 + wave[(x + phase) & 255]) + (random() - 0.5) * 0.11
    }
  }
  // Short open pores usually follow the grain. A few longer scuffs cut
  // across it. Wrap them over the boundary so the mip chain stays clean.
  for (let i = 0; i < 1400; i++) {
    const scuff = i < 15
    const x = random() * size,
      y = random() * size
    const slope = (random() - 0.5) * (scuff ? 2.3 : 0.09)
    const length = 2 + Math.floor(random() * (scuff ? 72 : 11))
    for (let j = 0; j < length; j++) {
      const k = at(Math.floor(x + j), Math.floor(y + j * slope))
      height[k] -= Math.sin((Math.PI * j) / length) * (scuff ? 0.43 : 0.28)
    }
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = at(x, y)
      data[i * 4] = 128 + 28 * (height[at(x - 1, y)] - height[at(x + 1, y)])
      data[i * 4 + 1] = 128 + 28 * (height[at(x, y - 1)] - height[at(x, y + 1)])
      data[i * 4 + 2] = 128 - 158 * height[i]
      data[i * 4 + 3] = 128 + 210 * height[i]
    }
  return tile(data, size)
}

export function oilFinish(oak, floor) {
  const detail = oiledGrain()
  for (const wood of [oak, floor]) {
    const boards = wood === floor
    const grain = texture(detail, uv().mul(boards ? vec2(8.7, 6.4) : vec2(7.4, 8.7)))
    const relief = texture(wood.normalMap)
    const micro = grain.rg.sub(0.5).mul(boards ? 0.64 : 0.48)
    wood.normalNode = normalMap(vec3(relief.xy.add(micro), relief.z), vec2(wood.normalScale.x))
    wood.colorNode = materialColor.rgb.mul(grain.a.mul(0.42).add(0.79))
    wood.roughnessNode = texture(wood.roughnessMap)
      .g.mul(wood.roughness)
      .add(grain.b.sub(0.5).mul(0.58))
      .clamp(0.28, 0.91)
  }
}

// A woven eight-point star framed by stepped diamonds. Each texel is one
// stitch. Mipmaps average the pattern down to dyed wool at a distance.
export function tapestry(wool) {
  const size = 64
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - 31.5),
        dy = Math.abs(y - 31.5)
      const u = Math.max(dx, dy),
        v = Math.min(dx, dy)
      const ring = u + v
      const petal = u < 21 && v * 2 < u && u + v * 2 < 22
      const diagonal = u < 13 && v * 2 > u && u - v < 4
      const star = (petal || diagonal) && ring > 4
      const diamond = ring === 25 || ring === 28 || ring === 36
      const inset = Math.abs(u - 24) + Math.abs(v - 24)
      const i = (y * size + x) * 4
      data[i] = star ? 168 : diamond ? 120 : inset < 3 ? 155 : 0
      data[i + 1] = ring < 4 || ring === 31 || inset === 6 ? 156 : 0
      data[i + 2] = ring === 27 || ring === 37 || inset === 7 ? 132 : 0
      data[i + 3] = 255
    }
  // Field coordinates are separate from the much finer herringbone yarn.
  // A zero mask leaves curtains, tassels and border stripes undyed.
  const layout = attribute('weave', 'vec3')
  const dye = texture(tile(data, size), layout.xy).rgb.mul(layout.z)
  const base = attribute('color', 'vec3')
  const light = mix(base, vec3(1.38, 1.01, 0.61), dye.r)
  const gold = mix(light, vec3(0.93, 0.42, 0.12), dye.g)
  wool.vertexColors = false
  wool.colorNode = materialColor.rgb.mul(mix(gold, vec3(0.06, 0.11, 0.092), dye.b))
}
