// The exact ski track, one record per mesh row, for the snow shader
// (src/gpu/ski-track.js). The mesh has a vertex every 40 cm along the track
// and only carries its coarse shape. The shader rebuilds the groove, its
// walls and the scraped edges per pixel from these records.
import * as T from 'three/webgpu'

export const ROWS = 2048,
  TEXELS = 3
// Half the running width of the ski, where the steel edges cut.
export const SKI_EDGE = 0.2

export function trackRows(ny) {
  const data = new Float32Array(ROWS * TEXELS * 4)
  const map = new T.DataTexture(data, ROWS, TEXELS, T.RGBAFormat, T.FloatType)
  map.minFilter = map.magFilter = T.NearestFilter
  map.needsUpdate = true
  const spacing = 42 / ny
  const rows = {
    map,
    data,
    spacing,
    // Course distance of the leading end of the current track.
    head: { value: 1e6 },
    // Tagging with id + 1 leaves zeroed and overwritten records invalid.
    write(id, { x, slope, half, depth, edge, left, right, hard, deep, skid }) {
      const i = (id % ROWS) * 4,
        line = ROWS * 4
      data.set([x, slope, half, id + 1], i)
      data.set([depth, edge, left, right], i + line)
      data.set([hard, deep, skid, 0], i + 2 * line)
      map.needsUpdate = true
    },
    clear(id) {
      const i = (id % ROWS) * 4
      if (data[i + 3] !== id + 1) return
      data[i + 3] = 0
      map.needsUpdate = true
    },
    reset() {
      data.fill(0)
      rows.head.value = 1e6
      map.needsUpdate = true
    },
  }
  return rows
}
