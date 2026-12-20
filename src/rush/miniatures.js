import * as T from 'three/webgpu'
import { Fn, float, sin as tslSin, positionGeometry, vec4, referenceAttribute } from 'three/tsl'
import { calderaFinish } from '../gpu/caldera.js'
import { kit } from './banks.js'
import { metalFinish } from './craft.js'

const { sin, cos, PI } = Math
const cream = 0xffe5bf,
  navy = 0x112f53,
  red = 0xd12419,
  birch = 0xe7b476

// These are batched with the rest of the hill. Tiny details are submitted
// only for the nearby strips, separately for each split-screen camera.
export function miniatures(course, add, box, materials, sightline, time, sky) {
  const round = new T.SphereGeometry(1, 9, 6)
  const can = new T.CylinderGeometry(1, 1, 1, 36)
  const handle = new T.TorusGeometry(0.53, 0.099, 8, 26)
  const trim = new T.TorusGeometry(1, 0.058, 8, 40)
  const plate = new T.BoxGeometry()
  const pennant = new T.ConeGeometry(0.51, 0.96, 3)
  pennant.rotateZ(PI)
  pennant.scale(0.12, 1, 1)
  // Pin the bunting to the thread, with gusts travelling down the run.
  const cloth = new T.MeshStandardNodeMaterial({ roughness: 0.88 })
  calderaFinish(cloth, 'linen', { repeat: [3, 1], strength: 0.28, contrast: 0.47 })
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cloth.positionNode = Fn(() => {
      // Bend in the pennant's own coordinates, then transform once per instance.
      const matrix = referenceAttribute('instanceMatrix', 'mat4')
      const phase = matrix.mul(vec4(0, 0, 0, 1)).z.mul(1.37).add(time.mul(5))
      const p = positionGeometry.toVar()
      const tip = float(0.48).sub(positionGeometry.y)
      p.x.addAssign(
        tip.mul(float(0.18).add(float(0.14).mul(tslSin(phase))).add(float(0.07).mul(tslSin(phase.mul(2.8))))),
      )
      p.y.addAssign(tip.mul(0.06).mul(float(1).add(tslSin(phase))))
      return matrix.mul(vec4(p, 1)).xyz
    })()
  }
  sightline(cloth)
  materials.set(pennant, cloth)
  const thread = new T.CylinderGeometry(0.03, 0.03, 1, 5)
  const steel = new T.MeshStandardNodeMaterial({ roughness: 0.36, metalness: 0.04 })
  const enamel = new T.MeshStandardNodeMaterial({ roughness: 0.24 })
  const detail = new Set([steel, cloth, enamel])
  for (const mat of [steel, enamel]) {
    metalFinish(mat, sky)
    if (mat !== steel) sightline(mat)
  }
  for (const g of [can, handle, trim, round]) materials.set(g, enamel)
  materials.set(plate, steel)

  for (const { x, s, r, h, type } of course.obstacles) {
    if (type !== 'flask' && type !== 'mug') continue
    const y = course.height(x, s)
    const band = (t, height, radius, color) => add(can, color, x, y + t, s, radius, height, radius)
    const rim = (t, radius, color) => add(trim, color, x, y + t, s, radius, radius, radius, PI / 2)
    if (type === 'flask') {
      band(1.42, 5, r, red)
      band(4, 0.24, r * 1.01, 0xc7ced6)
      band(4.2, 0.18, r * 0.9, red)
      band(4.61, 0.75, r, 0xb8c2d1)
      rim(h - 0.06, r * 0.965, 0xe2e6ee)
      rim(4.32, r * 0.99, navy)
      rim(3.86, r, 0xf6ddc2)
      for (let k = 0; k < 28; k++) {
        const a = (k * 2 * PI) / 28
        add(can, 0x929aa8, x + cos(a) * r, y + 4.64, s + sin(a) * r, 0.014, 0.55, 0.014)
      }
    } else {
      band(0.22, 2.45, r, cream)
      rim(h - 0.05, r, navy)
      band(h - 0.05, 0.02, r * 0.94, 0x402116)
      add(handle, navy, x + r, y + 0.93, s, 1, 1, 1)
      // Painted heart and two symmetric sprays of rosemaling on the enamel.
      for (const side of [-1, 1]) {
        add(round, red, x + side * 0.081, y + 0.92, s - r, 0.112, 0.2, 0.023, 0, 0, -side * 0.59)
        for (let i = 0; i < 5; i++) {
          const offset = 0.16 + 0.073 * i
          add(
            round,
            navy,
            x + side * offset,
            y + 0.66 + 0.09 * i,
            s - Math.sqrt(r * r - offset * offset),
            0.04,
            0.086,
            0.026,
            0,
            side * 0.41,
            side * (i % 2 ? 0.2 : -1.18),
          )
        }
      }
    }
  }

  // The same cross-sections as the support solver. Short pieces let the
  // engraved ruler and the cheese slicer follow each seeded hill.
  for (const d of course.decks) {
    // Thread short lengths of bunting between the craft sticks.
    const side = d.rail ? 1 : -1
    let last
    for (let k = 0; k <= 4; k++) {
      const s = d.s - 11 + 8 * k,
        x = course.line(s) + side * 7.2
      const y = course.height(x, s) + 2.13
      box(birch, x, y - 1.1, s, 0.14, 2.83, 0.15)
      if (last) {
        const dx = x - last.x,
          dy = y - last.y
        const cord = (t) => last.y + dy * t - 1.42 * t * (1 - t)
        // Six short chords follow the weight of the flags. Each triangle
        // is attached to the same segment, including across a bank.
        for (let j = 0; j < 6; j++) {
          const t = (j + 0.5) / 6
          const a = cord(j / 6),
            b = cord((j + 1) / 6)
          const u = last.x + dx * t,
            v = (a + b) / 2,
            z = s - 8 + t * 8
          const pitch = Math.atan2((b - a) * 6, 8)
          const yaw = Math.atan2(-dx, 8)
          add(
            thread,
            cream,
            u,
            v,
            z,
            1,
            Math.hypot(dx / 6, b - a, 8 / 6) + 0.025,
            1,
            pitch - PI / 2,
            0,
            Math.atan2(-dx, Math.hypot(8, (b - a) * 6)),
          )
          add(
            pennant,
            [red, cream, navy][j % 3],
            u,
            v - 0.41,
            z,
            1,
            1,
            1,
            pitch,
            yaw,
            0.09 * Math.sin(j * 1.62 + s),
          )
        }
      }
      last = { x, y }
    }
  }
  for (const d of course.decks) {
    const { s, x, width, levels, rail, length, ramp } = d
    if (!rail && kit.Slicer) {
      // Blender +Y becomes -Z in glTF. Conform the sheet to the same samples
      // as deckSupport, and bed the handle along the approach grade.
      const g = kit.Slicer.clone()
      const p = g.attributes.position
      const grip = g.boundingBox.max.z
      const approach = (levels[0] - course.height(x, s - grip)) / grip
      for (let j = 0; j < p.count; j++) {
        const t = -p.getZ(j)
        const i = Math.min(length - 1, Math.max(0, Math.floor(t)))
        const rise =
          t < 0 ? t * approach : levels[i] - levels[0] + (levels[i + 1] - levels[i]) * (t - i)
        p.setY(j, p.getY(j) + rise)
      }
      g.computeVertexNormals()
      g.computeBoundingBox()
      g.computeBoundingSphere()
      const slicer = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.49 })
      const grade = (levels[length] - levels[0]) / length
      metalFinish(slicer, sky, grade)
      detail.add(slicer)
      materials.set(g, slicer)
      add(g, 0xffffff, x, levels[0], s, 1, 1, 1)
      continue
    }
    // The segmented deck also works offline if the scenery kit is missing.
    if (ramp) {
      const pitch = Math.atan(ramp.levels[1] - ramp.levels[0])
      const span = ramp.length / cos(pitch)
      const y = (ramp.levels[0] + ramp.levels.at(-1)) / 2
      const centre = ramp.s + ramp.length / 2
      // A red-painted offcut with exposed birch edges and two launch arrows.
      box(birch, x, y - 0.1, centre, ramp.width, 0.17, span, pitch)
      box(red, x, y - 0.014, centre, ramp.width - 0.16, 0.035, span, pitch)
      for (const offset of [-0.6, 0.6]) {
        for (const side of [-1, 1])
          box(cream, x + side * 0.32, y + offset * sin(pitch) + 0.018,
            centre + offset * cos(pitch), 0.82, 0.035, 0.21, pitch, -side * 0.57)
      }
    }
    for (let i = 0; i < length; i++) {
      const a = levels[i],
        b = levels[i + 1],
        pitch = Math.atan(b - a)
      const part = (u, span, offset, w, color, lift = 0) => {
        add(
          plate,
          color,
          x + offset,
          a + (b - a) * u - 0.04 + lift,
          s + i + u,
          w,
          0.08,
          span / cos(pitch) + 0.002,
          pitch,
        )
      }
      if (!rail && i === 1) {
        part(0.19, 0.38, 0, width, 0xd7e0eb)
        for (const side of [-1, 1]) part(0.5, 0.24, side * (width / 2 - 0.1), 0.2, 0xd7e0eb)
        part(0.81, 0.38, 0, width, 0xf1f4fe, 0.018)
        part(0.5, 0.24, 0, width - 0.4, 0x1a2536, -0.055)
      } else part(0.5, 1, 0, width, rail ? 0xabbfd2 : 0xd7e0eb)
      if (rail) {
        for (const side of [-1, 1]) {
          part(0.5, 1, side * (width / 2 - 0.054), 0.09, red, 0.009)
          for (let k = 0; k < 4; k++) {
            const w = k ? 0.1 : 0.26
            part(k / 4, 0.036, side * (width / 2 - 0.11 - w / 2), w, navy, 0.012)
          }
        }
        if (i % 4 === 0) {
          const h = a - course.height(x, s + i) + 0.32
          box(birch, x, a - h / 2 - 0.1, s + i, width * 0.85, h, 0.48)
          add(can, navy, x, a - 0.24, s + i - 0.245, 0.083, 0.04, 0.083, PI / 2)
        }
      }
    }
    if (!rail) {
      const top = course.height(x, s - 2.3)
      const angle = Math.atan((levels[0] - top) / 2.3)
      add(can, 0xb76930, x, (top + levels[0]) / 2, s - 1.15, 0.26, 2.3 / cos(angle), 0.26, angle - PI / 2)
      for (const offset of [0.24, 1.94, 2.04])
        add(
          can,
          offset < 1 ? 0xcdced2 : 0x582918,
          x,
          levels[0] - offset * Math.tan(angle),
          s - offset,
          0.27,
          offset < 1 ? 0.32 : 0.049,
          0.27,
          angle - PI / 2,
        )
    }
  }

  return { materials: detail }
}
