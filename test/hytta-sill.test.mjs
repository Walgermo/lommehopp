import test from 'node:test'
import assert from 'node:assert/strict'
import { sillSnow } from '../src/krasj/hytta/exterior.js'
import { SILL } from '../src/krasj/hytta/layout.js'

test('Sill snow clears the opening, covers the beam and preserves the scenery seed', () => {
  for (const value of [0, 0.5, 1]) {
    let draws = 0
    const cap = sillSnow(() => {
      draws++
      return value
    })
    assert.equal(draws, 8)
    const { position, normal, uv } = cap.attributes
    const beamTop = SILL - 0.06
    let crowns = 0
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i)
      const v = uv.getY(i)
      assert.ok(normal.getY(i) > 0)
      if (v === 0 || v === 1) assert.ok(y < beamTop)
      if (Math.abs(x) > 5) continue
      assert.ok(y <= SILL)
      if (v === 0.5) {
        assert.ok(y > beamTop + 0.025)
        crowns++
      }
    }
    assert.ok(crowns > 0)
    cap.dispose()
  }
})
