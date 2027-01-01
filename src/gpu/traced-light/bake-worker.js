import { raceTerrain } from '../../finish.js'
import { jumpField } from '../../jump.js'
import { buildSceneChart } from './scene-chart.js'
import { bakeWasm } from './wasm.js'

let kernel, previous, lastCourse
self.onmessage = async ({ data: { chart, course, bounds, direction, options } }) => {
  try {
    kernel ??= WebAssembly.instantiateStreaming(fetch('/light.wasm'))
    if (course) {
      const terrain = course === 'race' ? raceTerrain : jumpField
      chart = buildSceneChart(terrain, bounds, course === lastCourse ? previous : undefined)
      const { width, depth, texel, minX, minS, ground } = chart
      previous = { width, depth, texel, minX, minS, ground }
      lastCourse = course
    }
    const light = bakeWasm((await kernel).instance.exports, chart, direction, options)
    self.postMessage(light, [light.data.buffer])
  } catch {
    self.postMessage(null)
  }
}
