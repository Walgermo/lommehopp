import test from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, MeshBasicMaterial, Scene } from 'three/webgpu'
import { batch, buffer, uploadPrefix } from '../src/gpu/particle-batch.js'
import { roomField } from '../src/krasj/hytta/indirect.js'
import { OBJECTS } from '../src/krasj/hytta/layout.js'
import { snowBed } from '../src/rush/snow-bed.js'

test('coast window preserves all triangles in view through camera cuts and turns', async () => {
  const T = await import('three/webgpu')
  const { coastWindow } = await import('../src/alpine.js')
  const grid = new T.PlaneGeometry(1, 1, 80, 12)
  const points = grid.attributes.position
  const cells = []
  for (let i = 0; i < points.count; i++) {
    const a = (i % 81 - 40) * 0.045
    const r = 100 + 50 * Math.floor(i / 81)
    points.setXYZ(i, r * Math.sin(a), (i % 5) - 2, -r * Math.cos(a))
    if (i >= 81 && i % 81 && i % 7) cells.push(i - 82, i - 81, i, i - 82, i, i - 1)
  }
  grid.setIndex(cells)
  const select = coastWindow(grid, 81, 12)
  const indices = grid.index.array
  const groups = (array) => {
    const faces = []
    for (let i = 0; i < array.length; i += 3) faces.push(array.slice(i, i + 3).join(','))
    return faces.sort()
  }
  assert.deepEqual(groups(indices), groups(cells))
  const camera = new T.PerspectiveCamera(55, 16 / 9, 0.1, 1000)
  camera.position.set(50, 0, 67)
  const world = new T.Matrix4().makeTranslation(50, 0, 67)
  const frustum = new T.Frustum()
  for (const yaw of [0, 1.8, -1, Math.PI, -0.4]) {
    camera.rotation.y = yaw
    camera.updateMatrixWorld()
    select(camera, world)
    const { start, count } = grid.drawRange
    assert.ok(count < indices.length)
    assert.equal(count === 0, yaw === Math.PI)
    frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const point = new T.Vector3()
    for (let i = 0; i < indices.length; i++) {
      if (i >= start && i < start + count) continue
      assert.ok(!frustum.containsPoint(point.fromBufferAttribute(points, indices[i]).applyMatrix4(world)))
    }
  }
})

test('independent snow beds preserve both channels across a wrap, row recycling and rewind', () => {
  const course = { height: () => 0, surface: () => 'snow', length: 1050 }
  const targets = new Map()
  let bytes = 0
  const backend = {
    isWebGPUBackend: true,
    get: (map) => targets.get(map),
    device: {
      queue: {
        writeTexture({ texture, origin: [x, y] }, data, { bytesPerRow }, [width, height]) {
          assert.equal(x, 0)
          assert.equal(width, texture.width)
          assert.equal(data.length, height * bytesPerRow)
          texture.data.set(data, y * bytesPerRow)
          bytes += data.length
        },
      },
    },
  }
  const beds = [snowBed(course, backend), snowBed(course, backend)]
  for (const { map } of beds) {
    const { width, height, data } = map.image
    targets.set(map, { version: map.version, texture: { width, height, format: 'rg8unorm', data: data.slice() } })
  }
  const skier = (s) => [{ id: 1, x: 0, y: 0, s, lean: 0, yaw: 0 }]
  beds[0].update(128, 0, skier(128))
  beds[1].update(42, 0, skier(42))
  beds[0].update(129, 0.1, skier(129))
  assert.ok(bytes > 0 && bytes < beds[0].map.image.data.length / 10)
  for (const { map } of beds) assert.deepEqual(targets.get(map).texture.data, map.image.data)
  beds[0].update(182, 0.2, skier(129))
  beds[0].update(199, 0.3, skier(129))
  assert.ok(!beds[0].map.image.data.some(Boolean))
  for (const { map } of beds) assert.deepEqual(targets.get(map).texture.data, map.image.data)
  const { map } = beds[1]
  beds[1].update(12, -1, [])
  assert.ok(map.version > targets.get(map).version)
  assert.ok(!map.image.data.some(Boolean))
})

test('particle uploads follow live slots, including a seek past an invisible frame', () => {
  const scene = new Scene()
  const geometry = new BufferGeometry()
  const pigment = buffer(96)
  const pool = batch(scene, 'test', geometry, new MeshBasicMaterial(), [pigment])
  geometry.instanceCount = 81
  pool.flush()
  assert.deepEqual(pigment.updateRanges, [{ start: 0, count: 324 }])
  pool.reset()
  pool.flush()
  assert.equal(scene.children[0].visible, false)
  geometry.instanceCount = 3
  pool.flush()
  assert.equal(scene.children[0].visible, true)
  assert.deepEqual(pigment.updateRanges, [{ start: 0, count: 12 }])
  const transforms = buffer(400, 16)
  uploadPrefix(transforms, 8, 200)
  assert.deepEqual(transforms.updateRanges, [{ start: 3200, count: 128 }])
  uploadPrefix(transforms, 0, 200)
  assert.deepEqual(transforms.updateRanges, [])
  assert.equal(transforms.version, 1)
})

test('room light rectangle uploads reconstruct the full map through breakage, rewind and recovery', () => {
  const target = {}
  const gpu = new Uint8Array(200 * 320 * 4)
  let writes = 0
  const field = roomField(10, {
    isWebGPUBackend: true,
    get: () => target,
    device: {
      queue: {
        writeTexture({ origin: [x, y] }, data, { bytesPerRow }, [width, height]) {
          writes++
          for (let j = 0; j < height; j++)
            gpu.set(data.subarray(j * bytesPerRow, j * bytesPerRow + width * 4), ((y + j) * 200 + x) * 4)
        },
      },
    },
  })
  const broken = new Uint8Array(OBJECTS.length)
  field.update(broken)
  const { map } = field
  assert.equal(map.version, 1)
  const intact = map.image.data.slice()
  gpu.set(intact)
  target.version = map.version
  target.texture = { width: 200, height: 320, format: 'rgba8unorm' }
  field.update(broken)
  assert.equal(writes, 0)
  for (let i = 0; i < broken.length; i += 7) {
    broken.fill(1, i, i + 7)
    field.update(broken)
    assert.deepEqual(gpu, map.image.data)
  }
  assert.ok(writes > 1)
  assert.ok(gpu.every((v) => v === 0))
  broken.fill(0)
  field.update(broken)
  assert.deepEqual(gpu, intact)
  target.texture = undefined
  field.update(broken.fill(1))
  assert.equal(map.version, 2)
})

test('a kicked pebble only dirties its own vertices, even on a rewind before upload', async () => {
  const { undergrowth } = await import('../src/undergrowth.js')
  const { rng } = await import('../src/alpine.js')
  const scene = new Scene()
  const draw = undergrowth(
    scene,
    {
      jump: true,
      LENGTH: 105,
      slope: () => [0, 0],
      center: () => 0,
      height: () => 0,
    },
    [],
  )
  const { position, normal } = scene.children[0].geometry.attributes
  const base = position.array.slice()
  const rnd = rng(7433)
  const s = rnd(),
    x = -(3.25 + rnd() * 8.6)
  const rider = { x, s, v: 10, id: 1 }
  draw(s, 1, rider, 0)
  draw(s, 1, rider, 0.15)
  const [range] = position.updateRanges
  assert.equal(range.count, 7 * 4 * 3 * 3)
  assert.deepEqual(position.updateRanges, normal.updateRanges)
  assert.notDeepEqual(position.array, base)
  draw(s, 1, null, 0)
  draw(s, 1, { ...rider, v: 0 }, 0)
  assert.deepEqual(position.array, base)
  assert.deepEqual(position.updateRanges, [range])
})
