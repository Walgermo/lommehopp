import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { calderaFinish } from '../gpu/caldera.js'

// One cedar mail crate from the forest to the ferry.
export function parcel(
  gold = new T.MeshStandardMaterial({ color: 0xffbf22 }),
  alloy = new T.MeshStandardMaterial({ color: 0x173750 }),
) {
  const cargo = new T.Group()
  const cedar = new T.MeshStandardNodeMaterial({ color: 0xbb612c })
  calderaFinish(cedar, 'cedar', { repeat: [1, 0.64] })
  const plank = new RoundedBoxGeometry(1.87, 0.39, 1.51, 1, 0.038)
  const strap = new RoundedBoxGeometry(0.117, 1.36, 1.59, 1, 0.047)
  for (let i = 0; i < 3; i++) {
    const board = new T.Mesh(plank, cedar)
    board.position.y = 0.15 + i * 0.39
    cargo.add(board)
  }
  const lid = new T.Mesh(new RoundedBoxGeometry(1.97, 0.18, 1.61, 1, 0.051), gold)
  lid.position.y = 1.19
  cargo.add(lid)
  for (const side of [-1, 1]) {
    const band = new T.Mesh(strap, alloy)
    band.position.set(side * 0.84, 0.61, 0)
    cargo.add(band)
  }
  cargo.traverse((part) => {
    if (part.isMesh) part.castShadow = part.receiveShadow = true
  })
  return cargo
}

// The same sealed letter on drifting pickups, the sled and the delivery ring.
export function envelope() {
  const paper = document.createElement('canvas')
  paper.width = 384
  paper.height = 240
  const pen = paper.getContext('2d')
  pen.fillStyle = '#fff5d4'
  pen.fillRect(0, 0, 384, 240)
  pen.strokeStyle = '#b34527'
  pen.lineWidth = 12
  pen.strokeRect(0, 0, 384, 240)
  pen.beginPath()
  pen.moveTo(0, 240)
  pen.lineTo(192, 86)
  pen.lineTo(384, 240)
  pen.stroke()
  pen.fillStyle = '#fffbea'
  pen.lineWidth = 22
  pen.beginPath()
  pen.moveTo(0, 0)
  pen.lineTo(192, 148)
  pen.lineTo(384, 0)
  pen.fill()
  pen.stroke()
  pen.beginPath()
  pen.arc(192, 144, 35, 0, Math.PI * 2)
  pen.fillStyle = '#df2921'
  pen.fill()
  pen.lineWidth = 6
  pen.stroke()
  const map = new T.CanvasTexture(paper)
  map.colorSpace = T.SRGBColorSpace
  const ink = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x6a5136 })
  const letter = new T.Mesh(new RoundedBoxGeometry(2.8, 1.74, 0.19, 1, 0.09), ink)
  return letter
}
