import * as T from 'three/webgpu'
import { assets } from '../core/assets.js'
import { deadline } from '../core/deadline.js'
import { materialColor, materialRoughness, mix, normalMap, texture, uv, vec2 } from 'three/tsl'

// Shared by all renderers on the page. The packed WebPs contain DATA,
// including in alpha. Premultiplication would distort the tangent normals.
const tiles = new Map()
const TILE_WAIT = 10000
async function load(map, tag) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const request = new AbortController()
  try {
    map.image = await deadline(
      assets.image('/caldera/' + tag + '.webp', {
        priority: 'high',
        signal: request.signal,
        bitmap: { imageOrientation: 'flipY', premultiplyAlpha: 'none' },
      }),
      TILE_WAIT,
      'Caldera surface',
    )
    map.flipY = false
    map.needsUpdate = true
  } catch (error) {
    request.abort() // The warm-up waits for pending assets; drop a stuck one.
    // Texture detail is optional. A missing or stuck asset mustn't block the start gate.
    console.warn('Missing Caldera surface', tag, error)
    const pixel = document.createElement('canvas')
    pixel.width = pixel.height = 1
    const context = pixel.getContext('2d')
    context.fillStyle = 'rgba(128,128,154,0.5)'
    context.fillRect(0, 0, 1, 1)
    map.image = pixel
    map.needsUpdate = true
  }
}

export function calderaMap(tag) {
  if (!tiles.has(tag)) {
    const map = new T.Texture()
    map.name = 'Caldera · ' + tag
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.anisotropy = tag === 'snow' ? 8 : 2 // snow is seen at grazing angles
    tiles.set(tag, { map, ready: load(map, tag) })
  }
  return tiles.get(tag).map
}

// Include deferred TSL lookups before a first render or environment capture.
export function calderaReady(...tags) {
  for (const tag of tags) calderaMap(tag)
  return Promise.all(Array.from(tiles.values(), (tile) => tile.ready))
}

// Only for simple UV-mapped materials. Batched meshes use calderaMap directly
// to mask painted signs, snow and glass within their existing draw calls.
export function calderaFinish(
  material,
  tag,
  { repeat = [1, 1], strength = 0.5, contrast = 0.7, roughness = 0.3 } = {},
) {
  const data = texture(calderaMap(tag), uv().mul(vec2(...repeat)))
  material.colorNode = materialColor.mul(
    data.a
      .sub(0.5)
      .mul(2 * contrast)
      .add(1),
  )
  material.roughnessNode = mix(materialRoughness, data.b, roughness)
  material.normalNode = normalMap(data.xyz, vec2(strength))
  material.normalNode.unpackNormalMode = T.NormalRGPacking
  return material
}
