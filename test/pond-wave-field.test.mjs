import test from 'node:test'
import assert from 'node:assert/strict'
import { createWaveFieldCPU, createWaveFieldGPU, pondWaveGrid } from '../src/gpu/wave-field.js'
import { ENTRY, EXIT, HALF_WIDTH } from '../src/pond/physics.js'

const flat = [128, 128, 128, 0]

function pixel(field, x, y) {
  const i = (y * field.cols + x) * 4
  return Array.from(field.map.image.data.subarray(i, i + 4))
}

test('Pond mesh and solver share integer dimensions and actual sample spacing', () => {
  for (const [tier, shape] of [
    [63, 363],
    [84, 484],
    [105, 605],
  ].entries()) {
    const grid = pondWaveGrid(tier)
    const field = createWaveFieldCPU(grid)
    assert.deepEqual([field.cols, field.rows], shape)
    assert.deepEqual([field.map.image.width, field.map.image.height], shape)
    assert.equal(field.map.image.data.length, field.rows * field.cols * 4)
    assert.equal(grid.entry + grid.length, EXIT + 0.4)
    assert.ok(Math.abs(grid.dx * grid.width - (grid.cols - 1)) < 1e-10)
    assert.ok(Math.abs(grid.ds * grid.length - (grid.rows - 1)) < 1e-10)
    assert.ok(grid.kx + grid.ks <= 1, 'stable 2D wave propagation')
    assert.equal(createWaveFieldGPU({ backend: { isWebGLBackend: true } }, grid), null)
    field.map.dispose()
  }
})

test('Pond edge hits leave all four borders neutral and cannot wrap to an adjacent row', () => {
  const field = createWaveFieldCPU(pondWaveGrid(1))
  const { cols, rows } = field
  const initial = field.map.image.data.slice()
  field.disturb(0, ENTRY - 10, 0.81, 0.1, 0.4)
  field.disturb(-HALF_WIDTH, ENTRY, 1.3, 0.12, 0.71)
  field.disturb(HALF_WIDTH, EXIT, 1.3, 0.12, 0.71)
  field.step()
  field.upload()
  assert.ok(pixel(field, 1, 1)[3] > 0)
  assert.ok(pixel(field, cols - 2, rows - 2)[3] > 0)
  for (const x of [0, cols - 1]) {
    for (let y = 0; y < rows; y++) assert.deepEqual(pixel(field, x, y), flat)
  }
  for (const y of [0, rows - 1]) {
    for (let x = 0; x < cols; x++) assert.deepEqual(pixel(field, x, y), flat)
  }
  field.reset()
  field.step()
  field.upload()
  assert.deepEqual(field.map.image.data, initial)
  field.map.dispose()
})

test('Pond foam has the same 60 Hz decay and pre-step crest response as the CPU reference', () => {
  const field = createWaveFieldCPU(pondWaveGrid(2))
  const x = (field.cols - 1) / 2
  const y = (field.rows - 1) / 2
  const center = (ENTRY + EXIT) / 2
  assert.deepEqual(pixel(field, x, y), flat)
  field.disturb(0, center, 0.81, 0, 1)
  for (let i = 0; i < 60; i++) field.step()
  field.upload()
  assert.deepEqual(pixel(field, x, y), [128, 128, 128, Math.floor(220 * 0.991 ** 60)])
  field.reset()
  field.disturb(0, center, 0.81, -0.1, 0)
  field.step()
  field.upload()
  assert.deepEqual(pixel(field, x, y), [159, 128, 128, 0])
  field.step()
  field.upload()
  assert.equal(pixel(field, x, y)[3], Math.floor((0.0982 - 0.023) * 11 * 220))
  field.map.dispose()
})

test('a local wake matches a full-grid sweep through propagation, skipped uploads and resets', () => {
  const grid = pondWaveGrid(0)
  const local = createWaveFieldCPU(grid)
  const full = createWaveFieldCPU(grid)
  for (const center of [ENTRY + 4, EXIT - 3]) {
    local.reset()
    full.reset()
    // Zero impulses touch both ends without changing height or foam.
    // This forces the reference field to visit every interior row.
    full.disturb(0, ENTRY, 1, 0, 0)
    full.disturb(0, EXIT, 1, 0, 0)
    for (let tick = 0; tick < 40; tick++) {
      for (const field of [local, full]) {
        if (tick === 1) field.disturb(0, center, 1.2, 0.15, 0.43)
        if (tick === 15) field.disturb(3, (ENTRY + EXIT) / 2, 0.8, -0.09, 0.3)
        field.step()
        if (tick % 3 === 0) field.upload()
      }
      assert.deepEqual(local.map.image.data, full.map.image.data)
      for (let y = 1; y < grid.rows - 1; y++) {
        const s = grid.entry + y / grid.ds
        assert.equal(local.level(0, s), full.level(0, s))
        assert.equal(local.level(3, s), full.level(3, s))
      }
    }
  }
  local.map.dispose()
  full.map.dispose()
})
