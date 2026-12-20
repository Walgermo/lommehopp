import * as T from 'three/webgpu'

// One baked cloth surface per design. The doubled hem, stitched edge and
// reinforced hoist fade with the print's mip chain at racing distances.
export function raceFabric(paint) {
  const canvas = document.createElement('canvas')
  canvas.width = 440
  canvas.height = 320
  const ctx = canvas.getContext('2d')
  paint(ctx)
  ctx.fillStyle = 'rgba(10,23,48,.065)'
  for (let y = 0; y < 320; y += 4) ctx.fillRect(0, y, 440, 1)
  ctx.fillStyle = 'rgba(255,255,255,.065)'
  for (let x = 0; x < 440; x += 4) ctx.fillRect(x, 0, 1, 320)
  ctx.strokeStyle = 'rgba(9,17,36,.22)'
  ctx.lineWidth = 12
  ctx.strokeRect(6, 6, 428, 308)
  ctx.fillStyle = 'rgba(11,28,51,.22)'
  ctx.fillRect(0, 0, 33, 320)
  ctx.strokeStyle = 'rgba(255,252,238,.62)'
  ctx.lineWidth = 2
  ctx.setLineDash([6, 4])
  ctx.strokeRect(30, 9, 401, 302)
  for (const y of [26, 294]) {
    for (const [radius, color] of [
      [11, '#293649'],
      [9, '#d7e0e6'],
      [6, '#192339'],
    ]) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(16, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
