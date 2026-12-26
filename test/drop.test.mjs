import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Scene, Mesh } from 'three'
import { assets, parseModel } from '../src/core/assets.js'
import { boardingX, cableway, createDrop, dropFrame, dropTail, gondolaGlass } from '../src/drop.js'

for (const [name, seconds, solo] of [
  ['solo', 2.65, true],
  ['retry', 2, true],
  ['rush', 3, false],
]) {
  test(name + ' traverses from the side, stops before release and hands off at the start signal', () => {
    let previous = dropFrame(0, seconds, false, solo)
    assert.ok(previous.approach > 0)
    for (let i = 1; i <= seconds * 120; i++) {
      const frame = dropFrame(i / 120, seconds, false, solo)
      assert.ok(frame.approach <= previous.approach && frame.approach >= 0)
      if (frame.t >= -0.64) assert.equal(frame.approach, 0)
      if (frame.approach > 0) assert.equal(frame.fall, 0)
      previous = frame
    }
    assert.equal(previous.label, 'Kjør!')
    assert.ok(Math.abs(previous.lift - (solo ? dropTail(0) : 0)) < 1e-8)
    assert.equal(dropFrame(0, seconds, true, solo).approach, 0)
  })
}

test('carriers clear both towers and stop at each selected lane before release', () => {
  for (const [solo, limit, span] of [[true, 9, 13.8], [false, 28, 44]]) {
    const duration = solo ? 2 : 3
    for (const x of [-limit, 0, limit]) {
      const parked = boardingX(x, dropFrame(0, duration, false, solo))
      assert.ok(parked > x && parked + 1.1 < span)
      assert.equal(boardingX(x, dropFrame(duration - 0.64, duration, false, solo)), x)
      assert.equal(boardingX(x, dropFrame(0, duration, true, solo)), x)
    }
  }
  for (let i = 0; i <= 90; i++) {
    const f = dropFrame(i / 30, 3, false)
    assert.ok(Math.abs(boardingX(2, f) - boardingX(0, f) - 2) < 1e-9)
  }
})

test('the released cabin finishes on its cable, freezes with the clock and resets for retries', async (t) => {
  const glb = await readFile(new URL('../public/gondol.glb', import.meta.url))
  t.mock.method(assets, 'model', () => parseModel(new Uint8Array(glb).buffer))
  for (const solo of [true, false]) {
    const scene = new Scene()
    const line = cableway(scene, () => 7, solo ? 13.8 : 44, 420)
    const drop = createDrop(scene, gondolaGlass())
    await drop.ready
    const rig = scene.children.at(-1)
    const [frame] = rig.children
    const x = () => rig.position.x + frame.position.x
    const seconds = solo ? 2 : 3
    const launch = (left, lane = 9, reduced = false) =>
      drop.update(dropFrame(seconds - left, seconds, reduced, solo), lane, 7, line)
    launch(seconds)
    drop.depart(0, line)
    assert.equal(rig.visible, false, 'a preview alone must not arm a race')
    for (let i = 0; i < 2; i++) {
      launch(0.000005)
      const last = x()
      drop.depart(0.000005, line)
      assert.ok(rig.visible && frame.children[2].visible)
      assert.ok(Math.abs(x() - last) < 0.000022)
      assert.equal(frame.children[0].visible, false)
      if (!solo) assert.equal(rig.children[1].visible, false)
      drop.depart(0.1, line)
      const frozen = x()
      assert.ok(frozen < last)
      assert.equal(rig.position.y, line.base + line.rise(frozen) + 4.92)
      drop.depart(1, line)
      assert.equal(x(), 9 - 1.25)
      drop.depart(0.1, line)
      assert.equal(x(), frozen)
      line.structure.visible = false
      drop.depart(1, line)
      assert.equal(rig.visible, false)
      line.structure.visible = true
      drop.depart(1, line)
      assert.equal(rig.visible, true)
    }
    launch(seconds, -9, true)
    assert.equal(frame.children[0].visible, true)
    launch(0.1, -9, true)
    drop.depart(1, line)
    assert.equal(x(), -9)
    drop.update(null)
    drop.depart(1, line)
    assert.equal(rig.visible, false)
  }
})

test('the cable follows the start line and descends only at the outside pylon', () => {
  const span = 13.8
  const height = (x, s) => 100 - 0.6 * s + x * 0.03
  const { structure, base, rise } = cableway(new Scene(), height, span, 420)
  const wires = structure.children.filter((m) => m.geometry.type === 'TubeGeometry')
  assert.equal(wires.length, 2)
  for (const wire of wires) {
    const path = wire.geometry.parameters.path
    for (const { x, y, z } of path.getPoints(100)) {
      if (Math.abs(z) < 1e-6) assert.ok(Math.abs(y - base - rise(x) - 7.82) < 0.01)
      else assert.ok(Math.abs(x - span) < 1e-6 && y > height(x, -z))
    }
  }
})

test('gondola glass stays on the window faces and shares one opaque finish per lift', async () => {
  const glb = await readFile(new URL('../public/gondol.glb', import.meta.url))
  const { scene } = await parseModel(new Uint8Array(glb).buffer)
  const meshes = []
  scene.traverse((m) => { if (m.isMesh) meshes.push(m) })
  assert.equal(meshes.length, 1)
  const [car] = meshes
  const { position, _glass: mask } = car.geometry.attributes
  assert.equal(mask.count, position.count)
  assert.deepEqual(new Set(mask.array), new Set([0, 1]))
  for (let i = 0; i < position.count; i++) {
    if (mask.getX(i)) assert.ok(position.getY(i) > 0.56 && position.getY(i) < 1.65)
  }
  const other = car.clone()
  const glass = gondolaGlass()
  glass.mount(car)
  glass.mount(other)
  assert.equal(car.material, other.material)
  assert.ok(car.material.emissiveNode && car.material.vertexColors)
  assert.equal(car.material.transparent, false)
  const fallback = new Mesh()
  const original = fallback.material
  glass.mount(fallback)
  assert.equal(fallback.material, original)
  assert.ok(fallback.castShadow)
})

test('only the distant transverse lift filters its silhouette, keeping the physical shadow tube', () => {
  for (const station of [0, 116, 814]) {
    const { structure } = cableway(new Scene(), () => 0, 36, 0, station)
    const rope = structure.children.find((m) => m.geometry.type === 'TubeGeometry')
    assert.equal(rope.geometry.parameters.radius, 0.04)
    assert.equal(rope.castShadow, true)
    assert.equal(rope.material.transparent, station !== 0)
    if (!station) continue
    assert.ok(rope.material.castShadowPositionNode)
    assert.ok(rope.material.opacityNode)
    assert.equal(rope.material.depthWrite, false)
  }
})

test('the downhill return rope follows each bend without widening the physical wire', () => {
  for (const [span, length] of [[13.8, 840], [44, 1050]]) {
    const { structure } = cableway(new Scene(), (x, s) => 7 * Math.sin(s / 41) - 0.35 * s, span, length)
    const [start, line] = structure.children.filter((m) => m.geometry.type === 'TubeGeometry')
    assert.equal(start.material.transparent, false)
    assert.equal(line.geometry.parameters.radius, 0.029)
    assert.equal(line.material.transparent, true)
    assert.equal(line.material.depthWrite, false)
    assert.ok(line.material.opacityNode && line.material.castShadowPositionNode)
    assert.ok(line.castShadow)
    const { normal, ropeAxis } = line.geometry.attributes
    assert.equal(ropeAxis.count, normal.count)
    for (let i = 0; i < normal.count; i++) {
      const axis = line.geometry.tangents[Math.floor(i / (line.geometry.parameters.radialSegments + 1))]
      assert.ok(Math.abs(axis.y - ropeAxis.getY(i)) < 1e-6)
      assert.ok(Math.abs(axis.z - ropeAxis.getZ(i)) < 1e-6)
      assert.ok(Math.abs(axis.x - ropeAxis.getX(i)) < 1e-6)
      assert.ok(Math.abs(axis.y * normal.getY(i) + axis.z * normal.getZ(i)) < 1e-5)
    }
  }
})
