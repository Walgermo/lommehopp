import * as T from 'three/webgpu'
import { latheFinish } from './craft.js'
import { armAngle, armRadius, buoyOffset, buoyRadius, hubRadius } from './sections.js'

const navy = 0x102748,
  gold = 0xffb400,
  white = 0xfffdfa,
  red = 0xed321b,
  teal = 0x00aeb8

// Race pennants and flexible gate sleeves share the existing chunked batches.
export function pennants(course, add, pole, box, breakable) {
  for (const o of course.sections) {
    for (const side of [-1, 1]) {
      // Keep the escape lane clear. Only the outside flag points away from the hub.
      if (o.kind === 'spinner' && side !== o.side) continue
      const gate = o.kind === 'gate'
      const x = o.x + side * (gate ? o.width + 0.41 : o.width + (o.kind === 'spinner' ? 1.3 : 3.9))
      const y = course.height(x, o.s)
      const color = gate ? gold : red
      const h = gate ? 3.05 : 3.45
      const part = breakable(x, o.s, 0.16, h, side * 1.5)
      // The two halves meet flush until the peg snaps.
      for (const dir of [-1, 1]) {
        part(
          box(0xe5b77d, x, y + h / 2 - 0.23 + (dir * (h + 0.46)) / 4, o.s, 0.32, (h + 0.46) / 2, 0.1),
          dir < 0 ? 0 : 1,
        )
        part(
          box(color, x + side * 0.68, y + h - 0.91 + dir * 0.33, o.s - 0.093, 1.64, 0.66, 0.09),
          dir < 0 ? 2 : 3,
        )
        part(
          box(
            gate ? navy : white,
            x + side * 0.68,
            y + h - 0.91 + dir * 0.22,
            o.s - 0.155,
            0.66,
            0.2,
            0.025,
            0,
            0,
            side * dir * 0.82,
          ),
          dir < 0 ? 2 : 3,
        )
      }
      part(add(pole, 0xe5b77d, x, y + h, o.s, 0.32, 0.1, 0.32, Math.PI / 2), 1)
      for (const k of [0.31, 1.45])
        part(box(0xeacba0, x, y + h - k, o.s - 0.138, 0.36, 0.063, 0.085), k > 0.9 ? 0 : 1)
    }
  }
  // Slender piste brushes give the eye a nearby reference for speed.
  for (let s = 29; s < 1000; s += 13) {
    if (course.sections.some((o) => Math.abs(o.s - s) < 9)) continue
    for (const side of [-1, 1]) {
      if (course.crossing(side, s) || (side === course.picnic.side && Math.abs(s - course.picnic.s) < 11))
        continue
      const x = course.line(s) + side * 8
      const y = course.height(x, s)
      const part = breakable(x, s, 0.08, 1.42, side * 0.62, 0, 0.88)
      part(box(0xe1ae71, x, y + 0.55, s, 0.16, 1.75, 0.09))
      part(box(side < 0 ? red : teal, x + side * 0.28, y + 1.09, s, 0.69, 0.42, 0.11), 1)
    }
  }
}

// Two draw calls for the whole moving set. The arm follows the local slope
// between its hub and each tip instead of sweeping through the snow.
export function raceProps(root, course, sightline) {
  const mat = new T.MeshStandardNodeMaterial({ roughness: 0.41 })
  latheFinish(mat)
  sightline(mat)
  const tubes = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 18), mat, 96)
  const caps = new T.InstancedMesh(new T.SphereGeometry(1, 18, 10), mat, 32)
  for (const batch of [tubes, caps]) {
    batch.castShadow = batch.receiveShadow = true
    batch.frustumCulled = false
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    root.add(batch)
  }
  const obj = new T.Object3D(),
    tint = new T.Color(),
    up = new T.Vector3(0, 1, 0),
    axis = new T.Vector3()
  function part(batch, color, x, y, s, radius, height, vector) {
    obj.position.set(x, y, -s)
    obj.scale.set(radius, height, radius)
    if (vector) obj.quaternion.setFromUnitVectors(up, vector)
    else obj.quaternion.identity()
    obj.updateMatrix()
    batch.setMatrixAt(batch.count, obj.matrix)
    batch.setColorAt(batch.count++, tint.setHex(color))
  }
  function drum(x, s, radius, h, color) {
    const y = course.height(x, s)
    if (color === red) {
      // Sliding reels of red wool between pale wooden end discs.
      part(tubes, 0xb47a46, x, y - 0.18, s, radius, 1.25)
      part(tubes, 0xebbf87, x, y + 0.33, s, radius, 0.26)
      for (let i = 0; i < 12; i++) {
        part(
          tubes,
          i === 3 || i === 8 ? white : i % 2 ? 0xc41112 : red,
          x,
          y + 0.55 + i * 0.193,
          s,
          radius * (i % 2 ? 0.91 : 0.94),
          0.195,
        )
      }
      part(tubes, 0xebbf87, x, y + h - 0.14, s, radius, 0.3)
      part(tubes, 0x5c311e, x, y + h + 0.02, s, radius * 0.26, 0.022)
    } else {
      part(tubes, navy, x, y - 0.18, s, radius, 1.35)
      part(tubes, color, x, y + h * 0.5, s, radius * 0.96, h - 0.48)
      for (const band of [0.35, 0.67]) part(tubes, white, x, y + h * band, s, radius * 0.97, h * 0.087)
      part(caps, color, x, y + h - 0.25, s, radius * 0.96, 0.47)
      part(caps, navy, x, y + h + 0.18, s, radius * 0.42, 0.095)
    }
  }
  function beam(o, angle) {
    const dx = o.width * Math.cos(angle),
      ds = o.width * Math.sin(angle)
    const y = course.height(o.x, o.s) + 0.8
    const dy = course.height(o.x + dx, o.s + ds) + 0.8 - y
    axis.set(dx, dy, -ds)
    const length = axis.length()
    axis.normalize()
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6
      part(
        tubes,
        i === 5 || i === 1 ? red : i === 4 ? white : 0xe7b476,
        o.x + t * dx,
        y + t * dy,
        o.s + t * ds,
        i === 5 ? armRadius * 0.57 : armRadius,
        length / 6 + 0.005,
        axis,
      )
    }
    part(caps, red, o.x + dx, y + dy, o.s + ds, armRadius * 0.68, armRadius * 0.68)
  }
  return (s, time) => {
    tubes.count = caps.count = 0
    for (const o of course.sections) {
      if (o.s < s - 65 || o.s > s + 300) continue
      if (o.kind === 'buoys') {
        const x = o.x + buoyOffset(o, time)
        drum(x - o.width, o.s, buoyRadius, 3, red)
        drum(x + o.width, o.s, buoyRadius, 3, red)
      }
      if (o.kind === 'spinner') {
        drum(o.x, o.s, hubRadius, 2.3, gold)
        const angle = armAngle(o, time)
        beam(o, angle)
        beam(o, angle + Math.PI)
      }
    }
    for (const batch of [tubes, caps]) {
      batch.visible = batch.count > 0
      batch.instanceMatrix.needsUpdate = true
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true
    }
  }
}
