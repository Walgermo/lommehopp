import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three/webgpu'
import { parseModel } from '../src/core/assets.js'
import { assembleProps } from '../src/krasj/props.js'
import { impacts } from '../src/krasj/impacts.js'
import { createRun, groundHeight, HZ, step } from '../src/krasj/physics.js'
import { OBJECTS } from '../src/krasj/layout.js'

async function kitScene() {
  const file = await readFile(new URL('../public/krasj.glb', import.meta.url))
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  const kit = await parseModel(bytes)
  return kit.scene
}

test('Ski prints follow the bank and stop on timber, with loose snow cleared near the lens', () => {
  const scene = new T.Scene()
  const draw = impacts(scene, { tier: 0, mobile: true, reduced: { matches: true } })
  const camera = { position: new T.Vector3(0, 20, 0) }
  const trail = [1, 2].map(tick => ({
    x: 0, s: 1 + tick * 0.15, y: 2, air: 0, bank: 0.22, grade: 0, v: 16, lean: 0, tick,
  }))
  const run = { events: [], trail, kickAt: -HZ }
  const print = scene.getObjectByName('skiPrint')
  const crystals = scene.getObjectByName('snowCrumbs')
  draw(run, 2 / HZ, camera)
  assert.ok(print.visible && crystals.visible)
  const p = print.geometry.attributes.position
  assert.ok(Math.abs((p.getY(6) - p.getY(0)) / (p.getX(6) - p.getX(0)) - 0.22) < 1e-4)
  camera.position.set(0, 2, -1)
  draw(run, 2 / HZ, camera)
  assert.equal(crystals.count, 0)
  camera.position.set(0, 20, 0)
  for (const point of trail) {
    point.s += 345
    point.x = 11
  }
  draw(run, 2 / HZ, camera)
  assert.equal(print.visible, false)
  assert.equal(crystals.count, 0)
})

test('Krasj breakaways match authored collider bounds and replay at identical transforms', async () => {
  const scene = new T.Scene()
  const update = assembleProps(scene, { tier: 1, mobile: false, reduced: { matches: false } }, await kitScene())
  for (const kind of new Set([...OBJECTS.map(o => o.kind), 'luggage'])) {
    const { w, h, d } = OBJECTS.find(o => o.kind === (kind === 'luggage' ? 'crate' : kind))
    const body = scene.getObjectByName('krasj-' + kind)
    body.geometry.computeBoundingBox()
    const size = body.geometry.boundingBox.getSize(new T.Vector3())
    assert.ok(size.distanceTo(new T.Vector3(w, h, d)) < 1e-5, kind)
    assert.ok(scene.getObjectByName('krasj-' + kind + '-fragment-1'), kind)
  }
  function at(s) {
    const r = createRun()
    while (!r.done && r.s < s) step(r, 0)
    const camera = { position: new T.Vector3(r.x, r.y + 4, -r.s + 6) }
    update(r, r.tick / HZ, camera)
    return scene.children.filter(m => m.visible).map(m => {
      assert.ok(m.count > 0 && m.count <= m.instanceMatrix.count)
      const visible = m.instanceMatrix.array.slice(0, 16 * m.count)
      assert.ok(visible.every(Number.isFinite))
      return [m.name, visible]
    })
  }
  const start = at(0)
  const first = at(OBJECTS[0].s + 1)
  assert.ok(!start.some(([name]) => name.includes('fragment')))
  assert.ok(first.some(([name]) => name.includes('fragment')))
  at(350)
  assert.deepEqual(at(OBJECTS[0].s + 1), first)
  assert.deepEqual(at(0), start)
})

test('A missed snowman clears the sled crash continuously and rewinds in the same instance slot', async () => {
  // Hold right and accelerate for 0.25 s, then release right. The first
  // sled breaks at tick 143. The chase swings past the untouched hat.
  const scene = new T.Scene()
  const draw = assembleProps(scene, { tier: 1, mobile: false, reduced: { matches: false } }, await kitScene())
  const body = scene.getObjectByName('krasj-snowman')
  const coverage = body.geometry.attributes.propCoverage
  const loose = scene.getObjectByName('krasj-snowman-fragment-0')
  assert.ok(body.material.maskNode && body.material.maskShadowNode)
  assert.ok(!loose.geometry.attributes.propCoverage && !loose.material.maskNode)
  function sample(tick, eye) {
    const r = createRun()
    while (r.tick < tick) step(r, r.tick < 30 ? 9 : 1)
    assert.equal(r.broken[0], false)
    draw(r, tick / HZ, { position: new T.Vector3(...eye) })
    assert.ok(body.count >= 2)
    assert.ok(coverage.getX(1) > 0.5, 'the other snowman stays visible')
    return coverage.getX(0)
  }
  const approach = () => sample(90, [2.753, 4.805, -1.882])
  const middle = () => sample(149, [1.379, -0.871, -14.208])
  assert.equal(approach(), 1)
  assert.equal(sample(146, [2.339, 0.3, -12.92]), 1)
  const half = middle()
  assert.ok(half > 0.3 && half < 0.7)
  assert.equal(sample(152, [0.121, -2.429, -15.864]), 0)
  assert.equal(middle(), half)
  assert.equal(approach(), 1)

  // Freeze the skier and slide the camera across the old side cut.
  const o = OBJECTS[0]
  const r = { ...createRun(), s: o.s + 4, x: o.x + o.w / 2 + 0.51, y: o.base }
  function cross(offset) {
    draw(r, 0, { position: new T.Vector3(r.x + offset / 16000, o.base + 2, 4 - o.s) })
    return coverage.getX(0)
  }
  const [left, at, right, back, start] = [-1, 0, 1, 0, -1].map(cross)
  assert.ok(left < at && at < right && right - left < 0.001)
  assert.equal(back, at)
  assert.equal(start, left)
})

test('Steam follows the two cups on each intact café table, including replay seeks', () => {
  const scene = new T.Scene()
  const reduced = { matches: false }
  const draw = impacts(scene, { tier: 0, mobile: true, reduced })
  const haze = scene.getObjectByName('powderAndGlints').geometry
  const tables = OBJECTS.filter(o => o.kind === 'table' && o.house === 'cafe')
  const r = createRun()
  r.trail = []
  r.s = 93
  r.x = 18
  const camera = { position: new T.Vector3(r.x, tables[0].base + 3, -r.s + 5) }
  function sample(time) {
    draw(r, time, camera)
    return haze.attributes.particleCenter.array.slice(0, haze.instanceCount * 3)
  }
  const steam = sample(2)
  for (const table of tables) {
    for (const side of [-1, 1]) {
      const x = table.x + side * 0.72
      assert.ok(steam.some((pos, i) => i % 3 === 0 && Math.abs(pos - x) < 0.15 &&
        steam[i + 1] >= table.base + table.h - 0.01 && steam[i + 2] === -table.s))
    }
    r.broken[table.id] = true
  }
  assert.equal(sample(2.5).length, 0)
  r.broken.fill(false)
  assert.deepEqual(sample(2), steam)
  reduced.matches = true
  assert.equal(sample(2).length, 0)
})

test('Café and Grand glass bounces once, rests on the floor and rewinds exactly', () => {
  const scene = new T.Scene()
  const reduced = { matches: false }
  const draw = impacts(scene, { tier: 1, mobile: false, reduced })
  const shards = scene.getObjectByName('glassShards')
  const haze = scene.getObjectByName('powderAndGlints').geometry
  const glints = () => {
    for (let i = 0; i < haze.instanceCount; i++) if (haze.attributes.dust.getZ(i) > 0) return true
    return false
  }
  for (const zone of ['cafe', 'hotel']) {
    const o = OBJECTS.find(o => o.kind === 'glass' && o.zone === zone)
    const camera = { position: new T.Vector3(o.x, o.base + 5, -o.s + 12) }
    const hit = { id: o.id, tick: HZ, v: 22, vx: 0, side: 1, reaction: 'hit', bonus: '' }
    const run = { events: [hit], trail: [], kickAt: -HZ }
    function at(age) {
      draw(run, 1 + age, camera)
      return shards.instanceMatrix.array.slice(0, shards.count * 16)
    }
    const air = at(0.18)
    assert.ok(air.length && air.every(Number.isFinite))
    assert.equal(glints(), false)
    assert.equal(scene.getObjectByName('splinters').count, 0)
    const gaps = []
    // The first, long-lived piece stays in slot zero throughout its flight.
    for (let tick = 8; tick < HZ * 1.5; tick++) {
      const m = at(tick / HZ)
      gaps.push(m[13] - groundHeight(-m[14], m[12]))
    }
    const landed = gaps.findIndex(y => y < 0.055)
    assert.ok(landed > 0 && Math.max(...gaps.slice(landed)) > 0.065)
    const rest = at(1.7)
    assert.ok(rest.length && rest.length < air.length / 3)
    for (let i = 0; i < rest.length; i += 16) {
      const gap = rest[i + 13] - groundHeight(-rest[i + 14], rest[i + 12])
      assert.ok(gap > 0 && gap < 0.05)
    }
    assert.deepEqual(at(1.95), rest)
    assert.equal(at(4).length, 0)
    assert.deepEqual(at(0.18), air)
    assert.equal(at(-0.1).length, 0)
    hit.bonus = 'setup'
    at(0.18)
    assert.equal(glints(), true)
    reduced.matches = true
    assert.ok(at(0.18).length < air.length)
    assert.equal(glints(), false)
    reduced.matches = false
  }
})

test('A scored ricochet moves the authored breakaway to its destination at the recorded tick', async () => {
  const scene = new T.Scene()
  const reduced = { matches: false }
  const update = assembleProps(scene, { tier: 0, mobile: true, reduced }, await kitScene())
  const snowman = scene.getObjectByName('krasj-snowman')
  assert.ok(!snowman.geometry.attributes.propCoverage && !snowman.material.maskNode)
  const origin = new T.Vector3()
  const matrix = new T.Matrix4()
  for (const [kind, first] of [
    ['barrel', 'cask'], ['sled', 'runners'], ['cart', 'frame'], ['log', 'front'],
    ['table', 'top'], ['support', 'beam'], ['bell', 'hammer'],
  ]) {
    const source = OBJECTS.find(o => o.kind === kind)
    const target = OBJECTS.find(o => o.s > source.s + 1.5 && Math.abs(o.x - source.x) < 5)
    const mesh = scene.getObjectByName('krasj-' + kind + '-fragment-0')
    assert.equal(mesh.geometry.name, first)
    const run = createRun()
    run.x = source.x
    run.s = source.s
    run.y = source.base
    const camera = { position: new T.Vector3(run.x, run.y + 5, -run.s + 10) }
    run.events.push({
      id: source.id, tick: 120, launches: [{ id: target.id, tick: 144 }],
      v: 22, vx: 0, side: 1, reaction: 'hit',
    })
    function at(tick) {
      run.tick = tick
      update(run, tick / HZ, camera)
      assert.equal(mesh.count, 1)
      mesh.getMatrixAt(0, matrix)
      assert.ok(matrix.elements.every(Number.isFinite))
      return origin.setFromMatrixPosition(matrix).clone()
    }
    const start = at(120)
    const middle = at(132)
    assert.ok(start.distanceTo(middle) > 0.2)
    const end = at(144)
    assert.ok(Math.abs(end.x - target.x) < 1e-4)
    assert.ok(Math.abs(end.z + target.s) < 1e-4)
    assert.ok(end.y >= target.base)
    assert.deepEqual(at(132), middle)
    reduced.matches = true
    assert.deepEqual(at(144).x, end.x)
    assert.deepEqual(at(144).z, end.z)
    reduced.matches = false
  }
})
