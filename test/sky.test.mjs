import test from 'node:test'
import assert from 'node:assert/strict'
import sky from '../src/sky.json' with { type: 'json' }
test('Sol, måne og fase stemmer med retningene i himmelmodellen', () => {
  const [day, night] = sky
  assert.ok(day.sun.alt > 0 && day.moon.alt < 0 && night.moon.alt > 0 && night.sun.alt < -18)
  for (const { sun, moon, phase } of sky) {
    for (const body of [sun, moon]) {
      assert.ok(Math.abs(Math.hypot(...body.dir) - 1) < 1e-8)
      assert.ok(Math.abs(body.dir[1] - Math.sin((body.alt * Math.PI) / 180)) < 1e-7)
      assert.ok(body.radius > 0.004 && body.radius < 0.005)
    }
    const dot = sun.dir.reduce((a, s, i) => a + s * moon.dir[i], 0)
    assert.ok(Math.abs(0.5 * (1 - dot) - phase) < 0.02)
  }
})
