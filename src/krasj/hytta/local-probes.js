import * as T from 'three/webgpu'
import { assets } from '../../core/assets.js'

export const zones = [
  ['ceramics', 8.18, 1.74, -25.4],
  ['slate', 0, 1.52, -46.7],
]

// Prefiltered HDR cubemaps, 64px faces, including Three's extra roughness levels.
export async function localProbes() {
  const probes = new Map()
  await Promise.all(
    zones.map(async ([name, x, y, z]) => {
      try {
        const data = await assets.bytes('/hytta/probe-' + name + '.bin', { priority: 'low' })
        if (data.byteLength !== 262080) throw Error('Invalid probe')
        let offset = 0
        function level(size) {
          const images = Array.from({ length: 6 }, () => {
            const face = new Uint16Array(data, offset, size * size * 4)
            offset += face.byteLength
            return new T.DataTexture(face, size, size, T.RGBAFormat, T.HalfFloatType)
          })
          return new T.CubeTexture(images)
        }
        const map = level(64)
        map.type = T.HalfFloatType
        map.generateMipmaps = false
        map.mipmaps = [32, 16, 8, 4, 2].map(level)
        map.magFilter = T.LinearFilter
        map.minFilter = T.LinearMipmapLinearFilter
        map.needsUpdate = true
        probes.set('Hytta · ' + name, { map, origin: new T.Vector3(x, y, z) })
      } catch {
        // The default cabin probe stays bound if an optional bake is missing.
      }
    }),
  )
  return probes
}
