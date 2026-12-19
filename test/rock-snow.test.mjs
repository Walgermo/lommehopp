import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Vector3 } from 'three'
import * as terrain from '../src/physics.js'
import { collision } from '../src/fall.js'
import { rockSnow } from '../src/rock-snow.js'
import { granules } from '../src/granules.js'

const flat = { height: () => 0, slope: () => [0, 0] }
const rock = [0, 0, 'rock', 1, 1]
const up = new Vector3(0, 1, 0)
function stamp(caps, speed = 12, slip = 0) {
  return caps.strike(rock, new Vector3(0, 0.86, 0), up, new Vector3(slip, -speed, 0), 0.1, true)
}
test('Direktetreff river bort mer snø enn streif, og samme treff tømmer bare feltet én gang', () => {
  const caps = rockSnow(flat)
  const graze = stamp(rockSnow(flat), 0, 6)
  const hit = stamp(caps)
  assert.ok(hit.volume > graze.volume && graze.volume > 0)
  assert.equal(graze.v.x, 6)
  assert.ok(caps.flush())
  assert.equal(stamp(caps), undefined)
  assert.equal(caps.flush(), false)
  assert.equal(caps.pixels[2 * (32 * 64 + 32)], 255)
  assert.ok(caps.pixels.some((n, i) => i % 2 && n > 0))
  assert.equal(caps.pixels[0], 0)
  assert.equal(stamp(caps, 0), undefined)
})
test('Bare sider, begravd snø og trær gir ingen falsk snøsprut', () => {
  const caps = rockSnow(flat)
  const args = [new Vector3(1.1, -0.16, 0), new Vector3(1, 0, 0), new Vector3(-2, 0, 0), 0.1, false]
  assert.equal(caps.strike(rock, ...args), undefined)
  assert.equal(caps.strike([0, 0, 'pine', 1, 1], ...args), undefined)
  assert.equal(caps.flush(), false)
  assert.equal(stamp(rockSnow({ height: (x, z) => (x || z ? 3 : 0) })), undefined)
})
test('Steintreff i Granskaret gjenskapes i reprisen uten spor fra forrige forsøk', () => {
  const caps = rockSnow(terrain)
  const r = terrain.createRun(4)
  while (r.status === 'running') terrain.step(r, 0)
  const { point, normal, hit } = collision(r)
  const strike = () => caps.strike(hit, point, normal, new Vector3(r.vx, r.vy, -r.v), 0.066, true)
  const first = strike()
  const pixels = caps.pixels.slice()
  assert.ok(first.volume > 0 && first.pos.distanceTo(point) < 0.45)
  caps.reset()
  assert.ok(!caps.pixels.some(Boolean) && !caps.centres.some(Boolean))
  assert.deepEqual(strike(), first)
  assert.deepEqual(caps.pixels, pixels)
})
test('Granite still samples the struck-rock snow atlas so a hit can clear the crown', async () => {
  const src = await readFile(new URL('../src/forest.js', import.meta.url), 'utf8')
  assert.match(src, /sampleMap\(map\)/)
  assert.match(src, /buffer\(caps\.centres/)
  assert.match(src, /capMap\.sample\(atlas\)/)
  assert.match(src, /coat\.mul\(float\(1\)\.sub\(scrape\)\)/)
  assert.match(src, /pos\.y\.addAssign\(snow\.g/)
})
test('Snøklumper bremses av terrenget uavhengig av bildefrekvens', () => {
  function landing(rate) {
    let mesh
    const crumbs = granules({ add: (m) => (mesh = m) }, flat, { value: 1 })
    crumbs.shed(0, 0.86, 0, 2, 1, 0, 0, 0.07, rock)
    for (let i = 0; i <= rate * 3; i++) crumbs.draw(i / rate)
    const p = mesh.instanceMatrix.array.slice(12, 15)
    assert.ok(p[0] > 1 && p[1] > 0 && p[1] < 0.07)
    crumbs.draw(5)
    assert.deepEqual(mesh.instanceMatrix.array.slice(12, 15), p)
    crumbs.reset()
    crumbs.draw(0)
    assert.equal(mesh.count, 0)
    return p
  }
  assert.deepEqual(landing(24), landing(120))
})
