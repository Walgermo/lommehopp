import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { column, extraColumns } from '../src/strip.js'
import { tracks } from '../src/tracks.js'
import { raceTerrain } from '../src/finish.js'
import { createRun, step } from '../src/physics.js'
import { jumpField, createJump, stepJump } from '../src/jump.js'

for (const m of [raceTerrain, jumpField])
  for (const mobile of [true, false]) {
    test(
      'Ingen omvendte trekanter eller åpne skjøter på ' +
        (m.jump ? 'hoppbord' : 'utløp') +
        (mobile ? ' mobil' : ' PC'),
      () => {
        const nx = extraColumns + (mobile ? (m.jump ? 80 : 90) : 138),
          ny = m.jump ? 140 : mobile ? 75 : 105
        const tile = m.jump ? 0 : 10
        const parts = []
        for (let i = tile; i <= tile + 2; i++) {
          const g = new T.PlaneGeometry(1, 1, nx, ny)
          const p = g.attributes.position
          g.setAttribute('color', new T.BufferAttribute(new Float32Array(p.count * 3), 3))
          for (let k = 0; k < p.count; k++) {
            const s = 42 * (i - 1 + Math.floor(k / (nx + 1)) / ny)
            const x = column(k % (nx + 1), nx, m.jump)
            p.setXYZ(k, x, m.height(x, s), -s)
          }
          parts[i] = { geometry: g }
        }
        const draw = tracks(parts, nx, ny, m)
        const frames = [],
          r = m.jump ? createJump(0) : createRun(0)
        while (r.status === 'running') {
          if (m.jump) stepJump(r)
          else step(r, 0)
          frames.push({ ...r })
        }
        draw(r, frames, m.jump ? 0.24 : 3.2)
        let rows = 0
        for (let i = tile; i < tile + 3; i++) {
          const g = parts[i].geometry,
            p = g.attributes.position
          rows += g.userData.trackRows?.size || 0
          for (let k = 0; k < p.count; k++) if (k % (nx + 1) !== 0) assert.ok(p.getX(k) > p.getX(k - 1))
          if (i !== tile) {
            const other = parts[i - 1].geometry.attributes.position
            const base = ny * (nx + 1)
            for (let k = 0; k <= nx; k++) {
              assert.equal(p.getX(k), other.getX(base + k))
              assert.equal(p.getY(k), other.getY(base + k))
            }
          }
          for (const j of g.userData.trackRows?.keys() ?? []) {
            if (j === ny) continue
            const idx = g.index.array
            for (let k = 6 * nx * j; k < 6 * nx * (j + 1); k += 3) {
              const a = idx[k],
                b = idx[k + 1],
                c = idx[k + 2]
              const y =
                (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
                (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))
              assert.ok(y > 0)
            }
          }
        }
        assert.ok(rows > 20)
      },
    )
  }
