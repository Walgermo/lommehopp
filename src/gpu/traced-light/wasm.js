import { packLight, SUN_TAN } from './trace.js'

// One private Wasm instance per lighting worker. No shared memory, atomics,
// per-ray callbacks or special HTTP headers. Nothing returned aliases the heap.
export function bakeWasm(
  { memory, __heap_base: heap, trace },
  chart,
  direction,
  { rays = 16, stride = 4, sunReach = 160, skyReach = 48, sunTan = SUN_TAN } = {},
) {
  const { width, depth, minX, minS, texel, high } = chart
  const count = width * depth
  if (
    ![width, depth, rays, stride].every(Number.isSafeInteger) ||
    width < 2 ||
    depth < 2 ||
    count > 2 ** 21 ||
    rays < 1 ||
    rays > 64 ||
    stride < 1 ||
    stride > 64 ||
    !(texel > 0) ||
    !Number.isFinite(texel + sunReach + skyReach)
  )
    throw RangeError('Invalid chart')
  const ground = chart.stand ?? chart.ground
  if (ground.length !== count || chart.top.length !== count) throw RangeError('Incomplete chart')
  const coarse = (Math.ceil((width - 1) / stride) + 1) * (Math.ceil((depth - 1) / stride) + 1)
  const start = heap.value + 32 * rays * 8
  const missing = start + (3 * count + 2 * coarse) * 4 - memory.buffer.byteLength
  if (missing > 0) memory.grow(Math.ceil(missing / 65536))
  const dirs = new Float64Array(memory.buffer, heap.value, rays * 32)
  for (let i = 0; i < 16; i++)
    for (let ray = 0; ray < rays; ray++) {
      const angle = ((ray + (i / 16 + 1 / 32)) / rays) * 2 * Math.PI
      const at = 2 * (i * rays + ray)
      dirs[at] = Math.cos(angle)
      dirs[at + 1] = Math.sin(angle)
    }
  const floats = (offset, size) => new Float32Array(memory.buffer, start + offset * 4, size)
  floats(0, count).set(ground)
  floats(count, count).set(chart.top)
  const [dx, dy, dz] = direction
  trace(
    heap.value,
    width,
    depth,
    texel,
    minX,
    minS,
    high,
    dx,
    dy,
    dz,
    Math.hypot(dx, dz),
    rays,
    stride,
    sunReach,
    skyReach,
    sunTan,
  )
  const layers = [floats(count * 3, coarse), floats(count * 3 + coarse, coarse)]
  const steps = packLight(chart, floats(count * 2, count), layers, stride, new Uint8Array(count * 4))
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}
