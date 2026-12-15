import * as T from 'three'
import { height, METRE, slope } from './physics.js'
import { rng } from './alpine.js'

// A real 30 cm carpenter's rule beside the release line, graduated in mm.
export function reference(scene) {
  const group = new T.Group()
  scene.add(group)
  const c = document.createElement('canvas')
  c.width = 3072
  c.height = 256
  const ink = c.getContext('2d')
  ink.fillStyle = '#fcbd34'
  ink.fillRect(0, 0, c.width, c.height)
  const rand = rng(123)
  for (let i = 0; i < 7800; i++) {
    ink.fillStyle = rand() < 0.5 ? '#d8881940' : '#fff6c537'
    ink.fillRect(rand() * c.width, rand() * 256, 31 * rand(), rand() * 4)
  }
  for (let mm = 0; mm <= 300; mm++) {
    const x = 36 + 10 * mm,
      cm = mm / 10
    ink.fillStyle = mm % 100 === 0 ? '#b3120c' : '#342318'
    ink.fillRect(x - 1, 0, mm % 10 === 0 ? 5 : 2, mm % 10 === 0 ? 94 : mm % 5 === 0 ? 61 : 36)
    ink.fillRect(x - 1, 256, 2, mm % 5 === 0 ? -47 : -24)
    if (mm % 10 === 0) {
      ink.font = 'bold 69px sans-serif'
      ink.textAlign = 'center'
      ink.fillText(cm, x, 177, 72)
    }
  }
  const albedo = new T.CanvasTexture(c)
  albedo.colorSpace = T.SRGBColorSpace
  albedo.anisotropy = 8
  const board = new T.Mesh(
    new T.BoxGeometry((3.072 * 0.1) / METRE, 0.052, 0.32),
    new T.MeshStandardMaterial({ map: albedo, roughness: 0.59 }),
  )
  board.castShadow = board.receiveShadow = true
  group.add(board)
  const coneGeo = new T.SphereGeometry(1, 7, 4),
    bark = new T.MeshLambertMaterial({ color: 0xffffff })
  const cone = new T.InstancedMesh(coneGeo, bark, 144)
  const temp = new T.Object3D()
  for (let k = 0; k < 144; k++) {
    const t = k / 144,
      a = k * 2.39996,
      r = 0.22 * Math.sqrt(4 * t * (1 - t)) * (1.23 - t * 0.62)
    temp.position.set(-1.8 + (t - 0.5) * 1.11, 0.164 + Math.sin(a) * r, -3.2 + Math.cos(a) * r + t * 0.43)
    temp.scale.set(0.118, 0.037, 0.073)
    temp.rotation.set(-a + 1.57, 0.12, 0.53)
    temp.updateMatrix()
    cone.setMatrixAt(k, temp.matrix)
    cone.setColorAt(k, new T.Color().setHSL(0.067, 0.44, 0.25 + rand() * 0.27))
  }
  cone.castShadow = cone.receiveShadow = true
  group.add(cone)
  let old = null
  return (r, ready) => {
    if (ready && old === null) {
      old = r.x
      // Keep these loose objects on the uphill side of the start.
      const x = -8.87,
        s = -1.21
      const a = height(x - 1.9, s + 0.16),
        b = height(x + 1.9, s - 0.16)
      board.position.set(x, (a + b) * 0.5 + 0.04, -s)
      board.rotation.set(Math.atan(slope(x, s)[1]), 0, Math.atan(slope(x, s)[0]), 'ZXY')
      cone.position.set(-8.15, height(-9.95, 0.085) + 0.048, 2.9)
    }
    group.visible = r.s < 6
  }
}
