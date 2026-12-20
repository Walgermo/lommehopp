import * as T from 'three/webgpu'
import { positionWorld, texture, vec2, vec3, vertexColor, normalWorld, smoothstep } from 'three/tsl'
import { composeField, DENSITY, WIDTH, HEIGHT, START } from './light-field.js'
import lightURL from './fjellvik.bin?url'

// HRC is baked in plan view. Use a linear, single-channel texture so both
// backends sample the same flux, with a broad shoulder on very bright texels.
export async function illumination(weather) {
  let field
  try {
    const response = await fetch(lightURL)
    if (!response.ok) throw Error('Missing village illumination')
    field = composeField(new Uint8Array(await response.arrayBuffer()))
  } catch (error) {
    console.warn('Using sky and sun lighting only', error)
    return { glow: vec3(0), flux: vec3(0).r, tint() {}, suit() {}, update() {} }
  }
  const map = new T.DataTexture(field.pixels, WIDTH, HEIGHT, T.RedFormat)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const uv = vec2(positionWorld.x, positionWorld.z.negate())
    .mul(DENSITY)
    .add(vec2(WIDTH / 2 + 0.5, 0.5 - START * DENSITY))
    .div(vec2(WIDTH, HEIGHT))
  // Keep high roofs and airborne debris out of the ground projection.
  // The room floor is flattened over the mean grade in the actual terrain.
  const above = positionWorld.y.sub(positionWorld.z.mul(0.294).max(-101))
  const flux = texture(map, uv).r.mul(smoothstep(5.5, 10.5, above).oneMinus())
  const gain = { natt: 1.24, blaatime: 1.03, morgen: 0.82, sno: 0.73, skyet: 0.76 }[weather] ?? 0.68
  const warm = vec3(1, 0.46, 0.136).mul(gain)
  const energy = flux.mul(1.75).div(flux.mul(1.8).add(1))
  const glow = warm.mul(energy)
  const light = glow.mul(smoothstep(-0.84, 0.08, normalWorld.y).mul(0.6).add(0.4))
  function tint(material, scale, print = false) {
    const base = print ? texture(material.map).rgb.mul(vertexColor().rgb) : vertexColor().rgb
    const reflected = light.mul(base.mul(0.86).add(0.14)).mul(scale)
    material.emissiveNode = material.emissiveNode?.add(reflected) ?? reflected
  }
  // A wardrobe change can revisit the same shared material many times.
  const suits = new WeakSet()
  function suit(material) {
    if (suits.has(material)) return
    suits.add(material)
    const reflected = light.mul(material.colorNode.mul(0.87).add(0.084))
    material.emissiveNode = material.emissiveNode?.add(reflected) ?? reflected
    material.needsUpdate = true
  }
  return {
    glow,
    flux,
    tint,
    suit,
    update(r) {
      if (field.update(r.broken)) map.needsUpdate = true
    },
  }
}
