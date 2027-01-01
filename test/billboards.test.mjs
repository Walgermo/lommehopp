import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { powder } from '../src/park/powder.js'
import { createRun, step } from '../src/park/physics.js'
import { powderSpeed, runningWidth, skierKg, snowDensity } from '../src/powder-work.js'
import { powderFX } from '../src/spray.js'

test('park mist uses one UV quad per live particle and clears when returning to the start', () => {
  const scene = new T.Scene()
  const draw = powder(scene, false, false)
  const veil = scene.children.find((o) => o.geometry.attributes.mist)
  const geometry = veil.geometry
  assert.ok(veil.isMesh && geometry.isInstancedBufferGeometry && veil.material.vertexNode)
  assert.equal(geometry.index.count, 6)
  assert.equal(geometry.attributes.uv.count, 4)
  assert.equal(geometry.attributes.position.count, 4)
  assert.ok(geometry.attributes.particleCenter.isInstancedBufferAttribute)
  assert.ok(geometry.attributes.mist.isInstancedBufferAttribute)
  const r = createRun()
  while (r.tick < 331) step(r, 0)
  draw(r, 720)
  assert.ok(geometry.instanceCount > 0)
  assert.ok(geometry.instanceCount <= geometry.attributes.mist.count)
  draw(createRun(), 720)
  assert.equal(geometry.instanceCount, 0)
})

test('spray ring rewinds and flurry quality changes only the live instance count', () => {
  const scene = new T.Scene()
  const weather = uniform(new T.Vector3(1, 0, 1))
  const quality = uniform(1)
  const spray = powderFX(
    scene,
    { slope: () => [0, 0] },
    false,
    uniform(0),
    new T.SpotLight(),
    weather,
    quality,
    { reset() {} },
  )
  const rider = {
    tick: 0,
    x: 0,
    s: 0,
    y: 0,
    v: 16,
    vx: 0,
    vy: 0,
    hard: 0,
    lean: 0,
    sink: 0,
    yaw: 0,
    brushes: [],
  }
  const frames = [rider]
  const draw = (tick) => spray.update(frames, { ...rider, tick }, 0, 720)
  const cloud = scene.children.find((o) => o.geometry.attributes.birth)
  const snow = scene.children.find((o) => o.renderOrder === 4)
  draw(1)
  const emitted = cloud.geometry.instanceCount
  assert.ok(emitted > 0 && emitted < cloud.geometry.attributes.birth.count)
  const max = snow.geometry.attributes.particleCenter.count
  assert.equal(snow.geometry.instanceCount, Math.floor(0.78 * max))
  draw(1)
  assert.equal(cloud.geometry.instanceCount, emitted)
  quality.value = 0
  draw(0)
  assert.equal(cloud.geometry.instanceCount, 0)
  assert.equal(snow.geometry.instanceCount, Math.floor(0.48 * max))
  quality.value = 2
  weather.value.z = 0
  draw(1)
  assert.equal(cloud.geometry.instanceCount, emitted)
  assert.equal(snow.geometry.instanceCount, max)
  assert.equal(snow.visible, false)
})

test('late snow contacts update only new ring slots across a wrap and idle frames', () => {
  const scene = new T.Scene()
  const spray = powderFX(
    scene,
    { slope: () => [0, 0], height: () => 0 },
    true,
    uniform(0),
    new T.SpotLight(),
    uniform(new T.Vector3(1, 0, 1)),
    uniform(1),
    { reset() {} },
  )
  const { attributes } = scene.children.find((o) => o.geometry.attributes.birth).geometry
  const contact = {
    pos: new T.Vector3(),
    v: new T.Vector3(1, 0, 0),
    n: new T.Vector3(0, 1, 0),
    radius: 0.1,
    impact: 1,
  }
  const streams = ['birth', 'particleCenter', 'launch', 'plane'].map((key) => attributes[key])
  const copies = streams.map((attr) => attr.array.slice())
  for (let i = 0; i < 38; i++) {
    spray.bounce(contact, 1, i / 120)
    spray.drawCrumbs()
    for (const [index, attr] of streams.entries()) {
      let length = 0
      for (const { start, count } of attr.updateRanges) {
        length += count
        copies[index].set(attr.array.subarray(start, start + count), start)
      }
      assert.equal(length, 55 * attr.itemSize)
      assert.deepEqual(copies[index], attr.array)
      attr.clearUpdateRanges()
    }
  }
  const versions = streams.map((attr) => attr.version)
  spray.drawCrumbs()
  assert.deepEqual(streams.map((attr) => attr.version), versions)
})

test('loose powder lifts off the edge deterministically without adding particles', () => {
  for (const mobile of [true, false]) {
    const scene = new T.Scene()
    const spray = powderFX(
      scene,
      { slope: () => [0, 0] },
      mobile,
      uniform(0),
      new T.SpotLight(),
      uniform(new T.Vector3()),
      uniform(1),
      { reset() {} },
    )
    const cloud = scene.children.find((o) => o.geometry.attributes.birth).geometry
    function burst(sink, x = 0) {
      spray.update([], { tick: 0 }, 0, 720)
      const frames = Array.from({ length: 15 }, (_, i) => ({
        tick: i + 1,
        x,
        y: 0,
        s: i / 6,
        v: 20,
        vx: 0,
        vy: 0,
        lean: 0,
        hard: 0,
        yaw: 0,
        sink,
        brushes: [],
      }))
      spray.update(frames, frames.at(-1), 0, 720)
      const { birth, launch } = cloud.attributes
      const dust = []
      for (let i = 0; i < cloud.instanceCount; i++) {
        if (birth.getW(i) >= 0.14) dust.push([Math.abs(launch.getX(i)), launch.getY(i)])
      }
      return { count: cloud.instanceCount, dust }
    }
    const packed = burst(0)
    const powder = burst(0.06)
    assert.deepEqual(burst(0.06), powder)
    // Sheltered and exposed lines differ only when there is loose snow.
    assert.deepEqual(burst(0, 4), packed)
    assert.notDeepEqual(burst(0.06, 4).dust, powder.dust)
    assert.equal(powder.count, packed.count)
    assert.equal(powder.dust.length, packed.dust.length)
    assert.ok(powder.dust.length > 0)
    for (const [i, [x, y]] of powder.dust.entries()) {
      assert.ok(x > packed.dust[i][0] && y > packed.dust[i][1])
    }
  }
})

test('touchdown sends paired fans along the snow plane within the landing budget', () => {
  const scene = new T.Scene()
  const spray = powderFX(
    scene,
    { slope: () => [0.15, -0.6] },
    false,
    uniform(0),
    new T.SpotLight(),
    uniform(new T.Vector3()),
    uniform(1),
    { reset() {} },
  )
  const cloud = scene.children.find((o) => o.geometry.attributes.birth).geometry
  function land(overrides = {}, flight = 8) {
    spray.update([], { tick: 0 }, 0, 720)
    const frame = {
      tick: 2,
      x: 0,
      y: 0,
      s: 0,
      v: 18,
      vx: 0,
      vy: -10.8,
      yaw: 0,
      lean: 0,
      deep: 1,
      hard: 0,
      sink: 0.06,
      shock: 1,
      snowContact: 'landing',
      brushes: [],
      ...overrides,
    }
    spray.update([{ air: 1, flight, brushes: [] }, frame], frame, 0, 720)
    const { birth, launch } = cloud.attributes
    const fans = []
    for (let i = 0; i < cloud.instanceCount; i++) {
      if (birth.getZ(i) < 1.5) continue
      const vx = launch.getX(i)
      const lift = launch.getY(i) - 0.15 * vx - 0.6 * launch.getZ(i)
      assert.ok(lift > 0 && lift < 5)
      assert.ok(birth.getY(i) < 0.4)
      fans.push(vx)
    }
    return { fans, count: cloud.instanceCount }
  }
  const flat = land()
  assert.deepEqual(land(), flat)
  assert.ok(flat.fans.length > 0)
  for (let i = 0; i < flat.fans.length; i += 2) {
    assert.equal(flat.fans[i], -flat.fans[i + 1])
  }
  const edged = land({ lean: 0.8 })
  assert.ok(-edged.fans[0] > edged.fans[1])
  assert.equal(land({ deep: 0 }).count, flat.count)
  assert.equal(land({ deep: 0 }).fans.length, 0)
  assert.equal(land({ hard: 1 }).fans.length, 0)
  assert.equal(land({}, 0.3).fans.length, 0)
  assert.ok(land({ shock: 0.35 }).fans.length < flat.fans.length)
  assert.ok(land({ deep: 0.2 }).fans.length < flat.fans.length)
})

test('a flat ski sheds a low wake while the loaded ski throws powder outside the turn', () => {
  const scene = new T.Scene()
  const spray = powderFX(
    scene,
    { alpine: true, slope: () => [0, 0] },
    false,
    uniform(0),
    new T.SpotLight(),
    uniform(new T.Vector3()),
    uniform(1),
    { reset() {} },
  )
  const cloud = scene.children.find((o) => o.geometry.attributes.birth).geometry
  function wake(lean) {
    spray.update([], { tick: 0 }, 0, 720)
    const frames = Array.from({ length: 24 }, (_, i) => ({
      tick: i + 1, x: 0, s: i / 6, y: 0, v: 20, vx: 0, vy: 0, yaw: 0,
      lean, hard: 0, deep: 0.8, sink: 0.04, load: 1, brushes: [],
    }))
    spray.update(frames, frames.at(-1), 0, 720)
    const { birth, launch } = cloud.attributes
    let left = 0, right = 0, n = 0, lift = 0
    for (let i = 0; i < cloud.instanceCount; i++) {
      if (birth.getW(i) < 0.14) continue
      const vx = launch.getX(i)
      if (vx > 0) right += vx
      else left -= vx
      lift += launch.getY(i)
      n++
    }
    assert.ok(n > 0)
    return { left, right, rise: lift / n, spread: (left + right) / n }
  }
  const flat = wake(0)
  const rightTurn = wake(1)
  const leftTurn = wake(-1)
  assert.ok(rightTurn.left > 2 * rightTurn.right)
  assert.ok(leftTurn.right > 2 * leftTurn.left)
  for (const turn of [leftTurn, rightTurn]) {
    assert.ok(turn.rise > flat.rise * 1.5)
    assert.ok(turn.spread > flat.spread * 1.5)
  }
  assert.deepEqual(wake(0), flat)
})

test('an unloaded traverse sheds snow relative to the slope on both edges', () => {
  function lift(grade) {
    const scene = new T.Scene()
    const spray = powderFX(
      scene,
      { slope: () => [grade, 0] },
      false,
      uniform(0),
      new T.SpotLight(),
      uniform(new T.Vector3()),
      uniform(1),
      { reset() {} },
    )
    const frame = {
      tick: 1, x: 0, s: 1, y: 0, v: 15, vx: 0, vy: 0, yaw: 0,
      lean: 0, hard: 0, deep: 0, sink: 0.01, load: 1, brushes: [],
    }
    spray.update([frame], frame, 0, 720)
    const geo = scene.children.find((o) => o.geometry.attributes.birth).geometry
    const { launch } = geo.attributes
    return Array.from({ length: geo.instanceCount }, (_, i) => launch.getY(i) - grade * launch.getX(i))
  }
  const flat = lift(0)
  const traverse = lift(0.3)
  assert.ok(flat.length && flat.length === traverse.length)
  for (const [i, y] of traverse.entries()) assert.ok(Math.abs(y - flat[i]) < 1e-6)
})

test('alpine snow stays inside the plough work budget on a banked slope', () => {
  const scene = new T.Scene()
  const spray = powderFX(scene, { alpine: true, slope: () => [0.25, -0.5] }, false,
    uniform(0), new T.SpotLight(), uniform(new T.Vector3()), uniform(1), { reset() {} })
  const cloud = scene.children.find((o) => o.geometry.attributes.birth).geometry
  const f = {
    tick: 1, x: 0, s: 0, y: 0, v: 20, vx: 0, vy: -10, yaw: 0, lean: 1,
    hard: 0, deep: 0.8, sink: 0.04, load: 1, brushes: [],
    throwL: 0.04, throwR: 0.01, resistance: 0.03,
  }
  const limit = (frame) => powderSpeed(frame, frame.resistance)
  assert.equal(limit({ ...f, load: 4 }), 2 * limit(f))
  assert.equal(limit({ ...f, sink: 0.16, throwL: 0.16, throwR: 0.04 }), limit(f) / 2)
  assert.equal(limit({ ...f, v: 1, vy: 0 }), 1)
  for (const patch of [{ air: 1 }, { load: 0 }, { resistance: 0 }, { throwL: 0, throwR: 0 }]) {
    assert.equal(limit({ ...f, ...patch }), 0)
  }
  spray.update([f], f, 0, 720)
  assert.ok(cloud.instanceCount > 0)
  const { launch } = cloud.attributes
  for (let i = 0; i < cloud.instanceCount; i++) {
    const x = launch.getX(i), y = launch.getY(i), s = -launch.getZ(i)
    const speed2 = x * x + y * y + s * s
    assert.ok(speed2 > 0 && speed2 <= limit(f) ** 2 + 1e-5)
    assert.ok(Math.abs(y * f.vy + s * f.v - speed2) < 1e-4)
    assert.ok(y > 0.25 * x - 0.5 * s)
  }
})

test('scale model preserves the skier to swept snow mass ratio and density response', () => {
  assert.ok(Math.abs(skierKg - 0.04887) < 0.00001)
  assert.ok(Math.abs(runningWidth * 0.08 - 0.00932) < 0.00001)
  const f = { v: 25, vy: 0, vx: 0, sink: 0.04, load: 1, throwL: 0.03, throwR: 0.02, deep: 1, hard: 0 }
  assert.equal(snowDensity(f), 68)
  assert.equal(snowDensity({ ...f, deep: 0 }), 100)
  assert.equal(snowDensity({ ...f, hard: 1 }), 300)
  const fresh = powderSpeed(f, 0.03)
  const firm = powderSpeed({ ...f, hard: 1 }, 0.03)
  assert.ok(Math.abs((fresh / firm) ** 2 - 300 / 68) < 1e-6)
  // At full scale the same dimensionless energy budget gives the same
  // launch speed in simulation units (Froude similarity).
  const unit = 0.08 * 1.77 / 0.15
  const snowKg = 68 * 0.110 * (f.throwL + f.throwR) * unit ** 2
  const energy = 80.3 * 9.81 * 0.03 * unit * (f.throwL + f.throwR) / (2 * f.sink)
  assert.ok(Math.abs(0.5 * snowKg * fresh ** 2 * unit - energy) < 1e-6)
})
