import { detailEnabled } from './gpu/detail-policy.js'
import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Keep the translated print on both broad faces. The side panels and the
// snow borrow a solid red and white swatch from that same print.
export function finishBeam({ width, height, depth }) {
  const shell = new RoundedBoxGeometry(width, height, depth, 1, 0.11)
  const { position, uv } = shell.attributes
  // RoundedBoxGeometry stores its six non-indexed faces in ±X, ±Y, ±Z
  // order. Avoid interpolating the lettering over corners and underside.
  for (let i = 0; i < (position.count * 4) / 6; i++) uv.setXY(i, 0.328, 0.5)

  // Loft a broken snow lip. Bury both edges and taper the ends into
  // the roof, keeping the entire underside at the calibrated clearance.
  const drift = new T.PlaneGeometry(1, 1, 72, 6)
  const p = drift.attributes.position
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i)
    const across = -p.getY(i)
    const x = u * (width - 0.28)
    const mound =
      (0.16 + 0.055 * Math.sin(2.3 * x) + 0.04 * Math.cos(5.8 * x)) *
      T.MathUtils.smoothstep(0.5 - Math.abs(u), 0, 0.07)
    const a = across * Math.PI
    const crest = Math.max(0, Math.cos(a))
    const z = (depth * 0.32 + crest * mound * 1.55) * Math.sin(a)
    // A fractured, overhanging cornice on the leeward shoulder. The two
    // buried rows and the sign's UVs remain anchored to the frame.
    const lip =
      detailEnabled('silhouette') && across > 0
        ? mound * crest * (0.48 + 0.21 * Math.cos(8 * x) + 0.23 * Math.sin(13 * x))
        : 0
    p.setXYZ(i, x, height / 2 - 0.055 + 1.3 * crest * mound - lip * across, z + lip)
    drift.attributes.uv.setXY(i, 96 / 2048, 0.875)
  }
  drift.computeVertexNormals()
  return mergeGeometries([shell, drift.toNonIndexed()])
}

export function reinforceCorners(c, w, h) {
  c.save()
  // Sewn border, reinforced ends with paired rivets.
  c.lineWidth = 7
  c.strokeStyle = '#182a47'
  c.strokeRect(2, 2, w - 4, h - 4)
  c.strokeStyle = 'rgba(40,21,33,.34)'
  c.lineWidth = 3
  c.setLineDash([7, 5])
  c.strokeRect(11, 11, w - 22, h - 22)
  for (const x of [16, w - 16]) {
    c.fillStyle = '#142e4b'
    c.fillRect(x - 15, 0, 30, h)
    c.fillStyle = '#7191af'
    c.fillRect(x - 11, 0, 3, h)
    for (const y of [29, h - 29]) {
      c.fillStyle = '#0b1727'
      c.beginPath()
      c.arc(x, y, 8, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#d8e6f0'
      c.beginPath()
      c.arc(x, y - 2, 5, 0, Math.PI * 2)
      c.fill()
    }
  }
  c.restore()
}
