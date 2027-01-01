import { reliefUV } from '../../gpu/parallax.js'
import * as T from 'three/webgpu'
import { attribute, materialColor, mix, normalMap, texture, uv, vec2, vec3 } from 'three/tsl'
import { calderaMap } from '../../gpu/caldera.js'
import { roomProbe } from '../../gpu/room-probe.js'

// Install after the one-time capture so no shader can read back its
// own render target. All the table batches share one physical material.
export function bindCabinProbe(scene, origin, glass, locals) {
  const hall = new T.Box3(new T.Vector3(-10, -0.06, -50), new T.Vector3(10, 8.7, -18))
  const probe = roomProbe(scene.environment, origin, hall)
  scene.userData.roomProbe = probe
  const seen = new Set()
  for (const mesh of scene.children) {
    const material = mesh.material
    if (!material?.isMeshStandardNodeMaterial || seen.has(material)) continue
    const zone = locals?.get(mesh.name)
    if (zone) {
      material.envNode = roomProbe(zone.map, zone.origin, hall, scene.environment).environment(1.38)
      material.needsUpdate = true
      seen.add(material)
      continue
    }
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

// Retain the photographed boards and layer a finer, oil-darkened grain
// along each plank. Both UV layouts resolve a repeat around half a metre.
export function oilFinish(oak, floor) {
  const detail = calderaMap('walnut')
  for (const wood of [oak, floor]) {
    const boards = wood === floor
    const st = wood.userData.relief ? reliefUV(wood.roughnessMap, 0.00165, 5.6) : uv()
    const grain = texture(detail, st.mul(boards ? vec2(7.6, 6.4) : vec2(5.9, 8.7)))
    const relief = texture(wood.normalMap, st)
    const micro = grain.rg.sub(0.5).mul(boards ? 0.89 : 0.72)
    wood.normalNode = normalMap(vec3(relief.xy.add(micro), relief.z), vec2(wood.normalScale.x))
    wood.colorNode = texture(wood.map, st).rgb.mul(
      grain.a
        .sub(0.5)
        .mul(boards ? 0.58 : 0.79)
        .add(1),
    )
    wood.roughnessNode = texture(wood.roughnessMap, st)
      .g.mul(wood.roughness)
      .add(grain.b.sub(0.355).mul(0.9))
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
