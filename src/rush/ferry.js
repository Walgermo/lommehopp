import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Fn, attribute, positionLocal, sin, uniform } from 'three/tsl'
import { waterline } from './buoyancy.js'
import { raceBoat } from './shore.js'

const red = 0xd52b29,
  white = 0xfff7df,
  navy = 0x13253c,
  glass = 0x325372

// Painted coastal ferry. Bow to port in the chase view, spectators facing the hill.
// One opaque batch, shared across both cameras and their water reflections.
function ferryGeometry() {
  const pieces = []
  const box = new T.BoxGeometry()
  const fabric = new T.BoxGeometry(1, 1, 1, 10)
  const round = new T.SphereGeometry(0.5, 6, 4)
  function part(color, x, y, z, w, h, d, shape = box, angle = 0, lift = 0) {
    const g = shape.clone().scale(w, h, d).rotateZ(angle).translate(x, y, z)
    const tint = new T.Color(color)
    const rgb = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i)
    g.setAttribute('color', new T.BufferAttribute(rgb, 3))
    const pos = g.attributes.position
    const motion = new T.BufferAttribute(new Float32Array(pos.count * 2), 2)
    // Pin all three colours of the flag to the same mast.
    for (let i = 0; i < pos.count; i++) {
      motion.setXY(i, lift, shape === fabric ? (14.8 - pos.getX(i)) / 5.5 : 0)
    }
    g.setAttribute('motion', motion)
    pieces.push(g)
  }
  // Loft each hull stripe on the same sheer line, tapering toward the bow.
  for (const [low, high, color] of [
    [-1.5, 0.48, red],
    [0.48, 2.34, navy],
    [2.34, 2.62, white],
    [2.62, 3, red],
  ]) {
    const strip = new T.BoxGeometry(1, 1, 1, 14)
    const p = strip.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5
      const y = p.getY(i) > 0 ? high : low
      const beam = 1 - (1 - u) ** 7 - 0.22 * u ** 12
      p.setXYZ(
        i,
        (u - 0.5) * 32 - y * (1 - u) ** 4 * 0.75,
        y + 1.1 * (1 - u) ** 6,
        p.getZ(i) * (7.6 + 0.38 * y) * beam,
      )
    }
    strip.computeVertexNormals()
    part(color, 0, 0, 0, 1, 1, 1, strip)
  }
  // Saloon, wheelhouse, funnel, radar mast and twin lifebelts.
  part(white, -1, 4.33, 0, 21, 2.74, 6.7)
  part(navy, -1, 5.7, 0, 21.7, 0.25, 7.15)
  part(white, -6, 6.86, 0, 8, 2.28, 6.2)
  part(red, -6, 8.08, 0, 8.64, 0.34, 6.66)
  for (let i = -5; i <= 5; i++) part(glass, i * 1.8 - 1, 4.64, 0, 1.48, 1.18, 6.76)
  for (let i = -2; i <= 2; i++) part(navy, i * 1.48 - 6, 7.09, 0, 1.28, 1.23, 6.26)
  part(glass, -10, 7.09, 0, 0.1, 1.23, 5.82)
  const drum = new T.CylinderGeometry(0.45, 0.5, 1, 10)
  part(red, 0.4, 7.5, 0, 2.9, 3.6, 2.9, drum, -0.15)
  part(navy, 0.7, 9.42, 0, 2.9, 0.83, 2.9, drum, -0.15)
  part(navy, -6, 10.57, 0, 0.21, 4.8, 0.21)
  part(white, -6, 11.24, 0, 4.3, 0.24, 0.24)
  const ring = new T.TorusGeometry(0.74, 0.19, 4, 12)
  for (const x of [-9, 7]) part(0xff6921, x, 3.15, 3.66, 1, 1, 1, ring)

  // Ensign trails the same way as the bank pennants. The two crosses are
  // separate layers so the blue stays readable from the finish camera.
  part(navy, 14.8, 6.34, 0, 0.16, 6.8, 0.16)
  part(red, 12.05, 7.63, 0, 5.5, 4, 0.12, fabric)
  for (const [color, size, depth] of [
    [white, 1, 0.17],
    [navy, 0.5, 0.22],
  ]) {
    part(color, 13.05, 7.63, 0, size, 4, depth, fabric)
    part(color, 12.05, 7.63, 0, 5.5, size, depth + 0.01, fabric)
  }

  // A wave of knitted caps along the rail when the first skier splashes in.
  const coats = [0xf9ab13, red, 0x178eb0, white, 0x36b783]
  for (let i = 0; i < 12; i++) {
    const x = i * 1.56 - 9.65
    const y = 4.1 + 0.18 * Math.cos(11 * i)
    const coat = coats[i % coats.length]
    part(coat, x, y, 3.76, 0.97, 1.73, 0.83, round, 0, 0.38)
    part(0xffbc84, x, y + 0.92, 3.82, 0.81, 0.86, 0.84, round, 0, 0.48)
    part(coats[(i + 2) % coats.length], x, y + 1.23, 3.8, 0.98, 0.61, 0.98, round, 0, 0.48)
    part(coat, x + 0.5, y + 0.38, 3.82, 0.32, 0.99, 0.37, round, -0.45, 0.8)
  }
  for (let i = -5; i <= 5; i++) part(white, i * 2, 3.6, 4.25, 0.1, 1.25, 0.1)
  part(white, 0, 4.16, 4.25, 20.2, 0.13, 0.13)
  return mergeGeometries(pieces)
}

export function ferry(root, course) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const age = uniform(-1)
  const clock = uniform(0)
  const material = new T.MeshLambertNodeMaterial({ vertexColors: true })
  material.positionNode = Fn(() => {
    const p = positionLocal.toVar()
    const t = age.sub(p.x.mul(0.016)).clamp(0, 1.6)
    const lift = sin(t.mul(Math.PI / 0.8))
    const motion = attribute('motion', 'vec2')
    p.y.addAssign(motion.x.mul(lift).mul(lift))
    const free = motion.y
    p.z.addAssign(free.mul(sin(p.x.mul(1.7).add(clock.mul(4.3)))).mul(0.59))
    p.y.subAssign(
      free.mul(
        sin(p.x.add(clock.mul(2.7)))
          .mul(0.15)
          .add(0.52),
      ),
    )
    return p
  })()
  const boat = new T.Mesh(ferryGeometry(), material)
  boat.name = 'Fjordferga'
  const x = raceBoat.x,
    dock = course.length + raceBoat.s
  boat.position.set(x, 0, -dock)
  root.add(boat)
  return (s, seconds, riders) => {
    boat.visible = s > course.length - 650
    if (!boat.visible) return
    const t = reduced.matches ? 0 : seconds
    clock.value = t
    const yaw = -0.24
    const swell = waterline(x, dock, yaw, 3.2, 11, t)
    boat.position.y = swell.height
    boat.rotation.set(swell.pitch, yaw, swell.roll, 'YXZ')
    let first = Infinity
    for (const rider of riders) if (rider.finish != null) first = Math.min(first, rider.finish)
    age.value = reduced.matches || first > seconds * 1000 ? -1 : seconds - first / 1000
  }
}
