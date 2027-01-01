import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three/webgpu'
import { partWear } from '../src/gpu/part-wear.js'
import { contactPatch, fitContact } from '../src/gpu/contact-patch.js'
import { coverSites } from '../src/ground-cover.js'
import { spectatorDetail } from '../src/pond/arena.js'
import { zones } from '../src/krasj/hytta/local-probes.js'
import { parseModel } from '../src/core/assets.js'
import { assembleProps } from '../src/krasj/props.js'

test('wear distinguishes outward and inward folds, welded seams and open sheets', () => {
  function crease(z, extra = []) {
    const g = new T.BufferGeometry()
    g.setAttribute(
      'position',
      new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, -1, z, ...extra], 3),
    )
    return partWear(g)
  }
  const lip = crease(-1)
  assert.ok(lip[0] > 0.3)
  assert.equal(lip[1], lip[4])
  assert.equal(lip[2], 0)
  assert.ok(crease(1)[0] < -0.3)
  assert.ok(crease(0).every((x) => x === 0))
  assert.ok(crease(1, [0, 0, 0, 1, 0, 0, 0, 0, 0.1]).every((x) => x === 0))
  assert.ok(partWear(new T.PlaneGeometry()).every((x) => x === 0))
  assert.ok(partWear(new T.BoxGeometry()).every((x) => x > 0))
})

test('the same wear and decal coordinates survive detachment without changing the batch', async () => {
  const data = await readFile(new URL('../public/krasj.glb', import.meta.url))
  const kit = await parseModel(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  const scene = new T.Scene()
  assembleProps(scene, { tier: 1, mobile: false, reduced: { matches: false } }, kit.scene)
  for (const name of ['krasj-crate', 'krasj-barrel']) {
    const body = scene.getObjectByName(name)
    for (const attr of ['uv', 'color', 'surfaceWeight']) {
      const all = body.geometry.getAttribute(attr).array
      const parts = scene.children.filter((m) => m.name.startsWith(name + '-fragment-'))
      const values = parts.flatMap((m) => Array.from(m.geometry.getAttribute(attr).array))
      assert.deepEqual(values, Array.from(all))
    }
    assert.ok(body.geometry.attributes.surfaceWeight.array.some((w) => w > 0 && w < 1))
  }
})

test('contact normals are stable at any inclination and rotated receivers bound the disc', () => {
  const m = new T.Matrix4()
  for (const axis of [
    [0, 1, 0],
    [-0.36, 1, -0.7],
    [1, 0, 0],
    [0, 0, -1],
  ]) {
    const n = new T.Vector3(...axis).normalize()
    contactPatch(m, 1, 2, 3, ...axis, 2, 4)
    assert.ok(new T.Vector3(0, 1, 0).transformDirection(m).distanceTo(n) < 1e-6)
    assert.ok(Math.abs(m.determinant() - 8) < 1e-5)
  }
  const receiver = { x: 0, s: 3, w: 2, d: 4, angle: Math.PI / 2 }
  m.makeScale(2, 1, 2).setPosition(1.75, 0.01, -3)
  assert.ok(fitContact(m, receiver))
  assert.ok(Math.abs(m.elements[0] - 0.5) < 1e-6)
  m.setPosition(0, 0.01, -1.5)
  assert.equal(fitContact(m, receiver), false)
})

test('cover is deterministic, grouped by strip and clear of the course and ice', () => {
  const terrain = { center: () => 0, slope: () => [0, -0.3], LENGTH: 160, seed: 20 }
  const trees = [
    [5, 0, -7, 0.5, 4],
    [0, 0, -6, 0.2, 1],
    [6, 0, -152, 1, 3],
  ]
  const draw = () => coverSites(terrain, trees, [])
  const site = draw()
  const [x, s] = site(6, 8)
  assert.deepEqual([x, s], draw()(6, 8))
  assert.ok(x > 2.6 && s > 0 && s < 16)
  assert.equal(site(6, 8), undefined)
  assert.equal(site(6, 152), undefined)
  assert.equal(coverSites({ ...terrain, ice: () => 1 }, trees, [])(6, 8), undefined)
})

test('spectators retain full near triangles and switch with hysteresis, in both directions', () => {
  const geometry = new T.SphereGeometry(1, 12, 8)
  const near = geometry.index.count
  const select = spectatorDetail(geometry, [100, 0, 0, 0])
  select(99, 500)
  assert.equal(geometry.drawRange.count, near)
  select(70, 500)
  const far = geometry.drawRange.count
  assert.ok(far < near && far > 0)
  select(75, 500)
  assert.equal(geometry.drawRange.count, far)
  select(98, 500)
  assert.equal(geometry.drawRange.count, near)
  select(125, 500)
  assert.equal(geometry.drawRange.count, near)
  select(135, 500)
  assert.equal(geometry.drawRange.count, far)
  for (const i of geometry.index.array) assert.ok(i < geometry.attributes.position.count)
})

test('each local PMREM has six HDR faces at every roughness, with distinct room captures', async () => {
  const captures = []
  for (const [name] of zones) {
    const data = await readFile(new URL('../public/hytta/probe-' + name + '.bin', import.meta.url))
    let offset = 0
    for (let size = 64; size >= 2; size /= 2)
      for (let i = 0; i < 6; i++) {
        const end = offset + size * size * 8
        const face = data.subarray(offset, end)
        let lit = false
        for (let j = 0; j < face.length; j += 2) {
          const value = face.readUInt16LE(j)
          assert.notEqual(value & 0x7c00, 0x7c00)
          if (j % 8 !== 6 && value > 0) lit = true
        }
        assert.ok(lit)
        offset = end
      }
    assert.equal(offset, data.length)
    captures.push(data)
  }
  assert.notDeepEqual(captures[0], captures[1])
})
