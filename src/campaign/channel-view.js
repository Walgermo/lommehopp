import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { calderaFinish } from '../gpu/caldera.js'
import { graniteKit } from '../forest.js'
import { rockSnow } from '../rock-snow.js'
import { pondBuoy } from '../pond/arena.js'
import { harbour } from './crossings.js'
import { number } from './text.js'
import { createWater } from '../pond/water.js'

// The same 60 Hz solver as Vannsklie, loaded at the shoulders and propeller
// of a five-metre launch. Rewind skipped draws along its last velocity.
function hullContact(field, pose, lag) {
  const { vx, v, bank } = pose
  const x = pose.x - vx * lag
  const s = pose.s - v * lag
  const yaw = Math.atan2(vx, v) * 0.53
  const c = Math.cos(yaw),
    d = Math.sin(yaw)
  const speed = Math.min(1, Math.hypot(vx, v) / 5)
  for (const side of [-1, 1]) {
    const load = speed * (1 + side * bank * 0.24)
    field.disturb(x + side * c + 0.65 * d, s - side * d + 0.65 * c, 1.18, 0.0058 * load, 0.081 * load)
  }
  field.disturb(x - 2 * d, s - 2 * c, 0.94, 0.0026 * speed, 0.093 * speed)
}

function skerries(root, rocks) {
  const { granite, rock, rockDepth } = graniteKit(rockSnow({ height: () => 0 }))
  const mesh = new T.InstancedMesh(rock(innerWidth < 760), granite, rocks.length)
  mesh.customDepthMaterial = rockDepth
  const pose = new T.Object3D()
  rocks.forEach(({ x, s, radius }, i) => {
    pose.position.set(x, -0.21, -s)
    pose.scale.set(radius, 2.76, radius)
    pose.rotation.y = s * 2.34
    pose.updateMatrix()
    mesh.setMatrixAt(i, pose.matrix)
  })
  mesh.castShadow = mesh.receiveShadow = true
  root.add(mesh)
}

// Fixed bounds cover all three sections through retries and section changes.
export const channelSurface = { entry: -22, exit: 424, halfWidth: 38, resolution: 1.8, hullContact }

// A speed limit and brake symbol distinguish harbour signs from route arrows.
function speedBoards(root, ports) {
  if (!ports.length) return
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ink = canvas.getContext('2d')
  ink.fillStyle = '#112944'
  ink.fillRect(0, 0, 512, 256)
  ink.fillStyle = '#ffca28'
  ink.fillRect(9, 9, 494, 238)
  ink.fillStyle = '#112944'
  ink.fillRect(77, 44, 32, 110)
  ink.beginPath()
  ink.moveTo(23, 139)
  ink.lineTo(163, 139)
  ink.lineTo(93, 215)
  ink.fill()
  ink.textAlign = 'center'
  ink.font = '900 172px system-ui'
  ink.fillText(number(harbour.limit, 1), 327, 145)
  ink.font = 'bold 58px system-ui'
  ink.fillText('m/s', 327, 226)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(3.6, 1.8),
    new T.MeshBasicMaterial({ map }),
    ports.length * 4,
  )
  const pose = new T.Matrix4()
  let index = 0
  for (const p of ports)
    for (const side of [-1, 1])
      for (const dist of [0, harbour.length])
        mesh.setMatrixAt(index++, pose.makeTranslation(side * harbour.width, 2.5, -p + dist + 0.11))
  root.add(mesh)
}

export function channelWater(scene, renderer, camera, sky) {
  const water = createWater(scene, {
    renderer,
    camera,
    sky,
    sun: sky.sun,
    channel: channelSurface,
  })
  const cone = pondBuoy(sky)
  const mast = new T.CylinderGeometry(0.038, 0.06, 1.86, 10)
  const alloy = new T.MeshStandardMaterial({ color: 0x173750 })
  const flag = new T.PlaneGeometry(1.27, 0.84, 12, 1)
  const pos = flag.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const u = flag.attributes.uv.getX(i)
    pos.setXYZ(i, 1.27 * u, pos.getY(i) * (1 - 0.57 * u) - 0.1 * u, 0.11 * Math.sin(7 * u))
  }
  flag.computeVertexNormals()
  const gold = new T.MeshStandardMaterial({
    color: 0xffbe13,
    emissive: 0x843600,
    side: T.DoubleSide,
  })
  function buoy(root, x, side) {
    const float = new T.Mesh(cone.geometry, cone.material)
    float.position.set(x, 0.085, 0)
    float.scale.setScalar(1.28)
    const pole = new T.Mesh(mast, alloy)
    pole.position.set(x, 1.85, 0)
    const pennant = new T.Mesh(flag, gold)
    pennant.position.set(x, 2.34, 0)
    pennant.scale.x = -side
    root.add(float, pole, pennant)
  }
  // Reuse the same lacquer and cedar grain on the drifting mail crates.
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
  const run = { entryAt: 1, phase: 'water' }
  function draw(r, time) {
    const { x, s, vx, v, bank, tick } = r
    Object.assign(run, { x, s, vx, v, bank, tick })
    water.update(run, time)
    water.drawPicture(renderer)
  }
  return { draw, buoy, skerries, speedBoards, parcel: (obj) => obj.add(cargo.clone()) }
}
