import {
  Fn,
  If,
  instanceIndex,
  instancedArray,
  textureStore,
  float,
  uint,
  uvec2,
  vec4,
  uniform,
} from 'three/tsl'
import { DataTexture, LinearFilter, StorageTexture } from 'three/webgpu'
import { ENTRY, EXIT, HALF_WIDTH } from '../pond/physics.js'

// One sample on each edge. The padded pond isn't an integer number of nominal
// cells, so use the actual sample spacing for both the solver and the normals.
export function pondWaveGrid(tier) {
  return waveGrid(ENTRY, EXIT, HALF_WIDTH, [3, 4, 5][tier])
}

export function waveGrid(entry, exit, halfWidth, resolution) {
  const pad = 0.4
  const width = 2 * (halfWidth + pad)
  const length = exit - entry + 2 * pad
  const cols = Math.round(width * resolution) + 1
  const rows = Math.round(length * resolution) + 1
  const dx = (cols - 1) / width
  const ds = (rows - 1) / length
  // Linearized shallow water, wave speed 6 units/s at a fixed 60 Hz.
  return {
    width,
    length,
    entry: entry - pad,
    cols,
    rows,
    dx,
    ds,
    kx: ((6 * dx) / 60) ** 2,
    ks: ((6 * ds) / 60) ** 2,
  }
}

// Enough swell must survive the ten units to the bank to wash over the snow.
const damping = 0.982
const foamDecay = 0.991
const crestThreshold = 0.023
const crestGain = 11

// Clamp the impulse footprint to the interior so the fixed banks stay at rest.
// The CPU and compute dispatch visit the same small rectangle, even at entry.
function footprint({ width, entry, dx, ds, cols, rows }, x, s, radius) {
  if (!(radius > 0)) return null
  const u = Math.fround((x + width / 2) * dx)
  const v = Math.fround((s - entry) * ds)
  const rx = radius * dx
  const rs = radius * ds
  const x0 = Math.max(1, Math.floor(u - rx))
  const x1 = Math.min(cols - 2, Math.ceil(u + rx))
  const y0 = Math.max(1, Math.floor(v - rs))
  const y1 = Math.min(rows - 2, Math.ceil(v + rs))
  if (x1 < x0 || y1 < y0) return null
  return { x0, x1, y0, y1, u, v, sx: Math.fround(1 / rx), sy: Math.fround(1 / rs) }
}

export function createWaveFieldCPU(grid) {
  const { cols, rows, dx, ds, kx, ks } = grid
  const size = cols * rows
  let h = new Float32Array(size)
  let previous = new Float32Array(size)
  const foam = new Float32Array(size)
  const bytes = new Uint8Array(4 * size)
  const map = new DataTexture(bytes, cols, rows)
  map.magFilter = map.minFilter = LinearFilter
  // Track both height buffers and foam. A stencil step can reach only
  // one row past the last disturbance or the previous wave front.
  let first, last
  function disturb(x, s, radius, force, froth) {
    const area = footprint(grid, x, s, radius)
    if (!area) return
    const { x0, x1, y0, y1, u, v, sx, sy } = area
    first = Math.min(first, y0)
    last = Math.max(last, y1)
    for (let y = y0; y <= y1; y++) {
      for (let i = x0; i <= x1; i++) {
        const q = ((i - u) * sx) ** 2 + ((y - v) * sy) ** 2
        if (q >= 1) continue
        const j = y * cols + i
        previous[j] += force * (1 - 4 * q) * (1 - q) ** 2
        foam[j] = Math.min(1.3, foam[j] + froth * (1 - q) ** 2)
      }
    }
  }
  function step() {
    if (first > last) return
    first = Math.max(1, first - 1)
    last = Math.min(rows - 2, last + 1)
    const endRow = last + 1
    for (let y = first; y < endRow; y++) {
      const end = (y + 1) * cols - 1
      for (let i = y * cols + 1; i < end; i++) {
        const z = h[i]
        const bendX = h[i - 1] + h[i + 1] - 2 * z
        const bendS = h[i - cols] + h[i + cols] - 2 * z
        previous[i] = z + (z - previous[i]) * damping + kx * bendX + ks * bendS
        foam[i] = Math.max(foam[i] * foamDecay, Math.min(1, (z - crestThreshold) * crestGain))
      }
    }
    const old = previous
    previous = h
    h = old
  }
  function upload() {
    // A flat row next to a wave can still have a sloped normal.
    const endRow = Math.min(rows - 1, last + 2)
    for (let y = Math.max(1, first - 1); y < endRow; y++) {
      const end = (y + 1) * cols - 1
      for (let i = y * cols + 1; i < end; i++) {
        bytes[4 * i] = Math.min(255, Math.max(0, 128.5 + h[i] * 320))
        bytes[4 * i + 1] = Math.min(255, Math.max(0, 128.5 + (h[i + 1] - h[i - 1]) * 85 * dx))
        bytes[4 * i + 2] = Math.min(255, Math.max(0, 128.5 + (h[i - cols] - h[i + cols]) * 85 * ds))
        bytes[4 * i + 3] = Math.min(255, foam[i] * 220)
      }
    }
    map.needsUpdate = true
  }
  function reset() {
    first = rows
    last = 0
    h.fill(0)
    previous.fill(0)
    foam.fill(0)
    bytes.fill(128)
    for (let i = 3; i < bytes.length; i += 4) bytes[i] = 0
    map.needsUpdate = true
  }
  // Surface height in world units, for the wash at the waterline.
  function level(x, s) {
    const u = Math.min(cols - 1.001, Math.max(0, (x + grid.width / 2) * dx))
    const v = Math.min(rows - 1.001, Math.max(0, (s - grid.entry) * ds))
    const i = Math.floor(u),
      j = Math.floor(v)
    const a = u - i,
      b = v - j,
      k = j * cols + i
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + cols] * (1 - a) + h[k + cols + 1] * a) * b
  }
  reset()
  return { map, cols, rows, disturb, step, upload, level, reset, gpu: false }
}

// Native WebGPU compute. No readback on the game path.
export function createWaveFieldGPU(renderer, grid) {
  if (!renderer?.backend?.isWebGPUBackend) return null
  const { cols, rows, dx, ds, kx, ks } = grid
  const size = cols * rows
  const heightA = instancedArray(size, 'float')
  const heightB = instancedArray(size, 'float')
  const foamBuf = instancedArray(size, 'float')
  const map = new StorageTexture(cols, rows)
  map.magFilter = map.minFilter = LinearFilter

  const stride = uint(cols)
  const border = (x, y) =>
    x
      .equal(uint(0))
      .or(y.equal(uint(0)))
      .or(x.equal(uint(cols - 1)))
      .or(y.equal(uint(rows - 1)))

  function makeStep(h, previous) {
    return Fn(() => {
      const i = instanceIndex
      If(border(i.mod(stride), i.div(stride)).not(), () => {
        const z = h.element(i)
        const bendX = h
          .element(i.sub(uint(1)))
          .add(h.element(i.add(uint(1))))
          .sub(z.mul(2))
        const bendS = h
          .element(i.sub(stride))
          .add(h.element(i.add(stride)))
          .sub(z.mul(2))
        const next = z
          .add(z.sub(previous.element(i)).mul(damping))
          .add(bendX.mul(kx))
          .add(bendS.mul(ks))
        previous.element(i).assign(next)
        const foam = foamBuf.element(i)
        foam.assign(foam.mul(foamDecay).max(z.sub(crestThreshold).mul(crestGain).clamp(0, 1)))
      })
    })().compute(size)
  }

  const start = uniform(0, 'uint')
  const span = uniform(0, 'uint')
  const centerX = uniform(0)
  const centerY = uniform(0)
  const scaleX = uniform(0)
  const scaleY = uniform(0)
  const forceAmp = uniform(0)
  const frothAmp = uniform(0)

  function makeDisturb(previous) {
    return Fn(() => {
      const i = start.add(instanceIndex.div(span).mul(stride)).add(instanceIndex.mod(span))
      const x = float(i.mod(stride)).sub(centerX).mul(scaleX)
      const y = float(i.div(stride)).sub(centerY).mul(scaleY)
      const q = x.mul(x).add(y.mul(y))
      If(q.lessThan(1), () => {
        const weight = float(1).sub(q).mul(float(1).sub(q))
        previous.element(i).addAssign(forceAmp.mul(float(1).sub(q.mul(4))).mul(weight))
        const foam = foamBuf.element(i)
        foam.assign(foam.add(frothAmp.mul(weight)).min(1.3))
      })
    })().compute(size)
  }

  const flat = vec4(128 / 255, 128 / 255, 128 / 255, 0)
  function makePack(h) {
    return Fn(() => {
      const i = instanceIndex
      const x = i.mod(stride)
      const y = i.div(stride)
      If(border(x, y), () => {
        textureStore(map, uvec2(x, y), flat).toWriteOnly()
      }).Else(() => {
        const gx = h
          .element(i.add(uint(1)))
          .sub(h.element(i.sub(uint(1))))
          .mul(85 * dx)
        const gz = h
          .element(i.sub(stride))
          .sub(h.element(i.add(stride)))
          .mul(85 * ds)
        // RGBA8 storage rounds normalized values. Truncate first like Uint8Array.
        const packed = vec4(
          h.element(i).mul(320).add(128.5),
          gx.add(128.5),
          gz.add(128.5),
          foamBuf.element(i).mul(220),
        )
          .floor()
          .clamp(0, 255)
          .div(255)
        textureStore(map, uvec2(x, y), packed).toWriteOnly()
      })
    })().compute(size)
  }

  const steps = [makeStep(heightA, heightB), makeStep(heightB, heightA)]
  const impulses = [makeDisturb(heightB), makeDisturb(heightA)]
  const packs = [makePack(heightA), makePack(heightB)]
  const clear = Fn(() => {
    const i = instanceIndex
    heightA.element(i).assign(0)
    heightB.element(i).assign(0)
    foamBuf.element(i).assign(0)
    textureStore(map, uvec2(i.mod(stride), i.div(stride)), flat).toWriteOnly()
  })().compute(size)

  let ping = 0
  function reset() {
    renderer.compute(clear)
    ping = 0
  }
  // Initial lobby draw precedes the first run reset. Zero bytes decode as -0.4 height.
  reset()
  return {
    map,
    cols,
    rows,
    gpu: true,
    disturb(x, s, radius, force, froth) {
      const area = footprint(grid, x, s, radius)
      if (!area) return
      start.value = area.y0 * cols + area.x0
      span.value = area.x1 - area.x0 + 1
      centerX.value = area.u
      centerY.value = area.v
      scaleX.value = area.sx
      scaleY.value = area.sy
      forceAmp.value = force
      frothAmp.value = froth
      const impulse = impulses[ping]
      impulse.count = span.value * (area.y1 - area.y0 + 1)
      renderer.compute(impulse)
    },
    step() {
      renderer.compute(steps[ping])
      ping ^= 1
    },
    upload() {
      renderer.compute(packs[ping])
    },
    reset,
    dispose() {
      map.dispose()
      for (const kernel of [...steps, ...impulses, ...packs, clear]) kernel.dispose()
      heightA.dispose?.()
      heightB.dispose?.()
      foamBuf.dispose?.()
    },
  }
}
