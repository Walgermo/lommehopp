import { realNow } from './real-clock.js'

/**
 * Count shader and pipeline creation on a renderer's backend.
 *
 * Every mode builds its renderer through createGameRenderer, which calls
 * trackCompiles once. Benches and tools/check-compiles.mjs read
 * `window.__LOMMEHOPP_COMPILES__` before and after a scripted run: any
 * increase after the loading state is a mid-run compile hitch.
 *
 * WebGL: createProgram compiles one shader stage, createRenderPipeline links.
 * WebGPU: createProgram creates a shader module, createRenderPipeline builds
 * the GPURenderPipeline. Counting is a few integer adds per new pipeline.
 */

export const compileStats = {
  programs: 0,
  pipelines: 0,
  compute: 0,
  /** Wall time spent inside the backend calls (ms, synchronous part only). */
  ms: 0,
  /** The most recent pipeline labels (material type and object name). */
  recent: [],
}

const RECENT = 40

// Material, object and the pass it was built for: target texture, MSAA
// samples, MRT and clipping, so a recompile names the pipeline key that changed.
function label(renderObject) {
  const { material, object, context, clippingContext } = renderObject ?? {}
  const kind = material?.name || material?.type || 'material'
  const target = context?.renderTarget
  const pass =
    (target ? target.texture?.name || 'target' : 'canvas') +
    ':' +
    (context?.sampleCount ?? target?.samples ?? 0) +
    (context?.mrt ? ':mrt' : '') +
    (clippingContext?.cacheKey ? ':clip' : '')
  return (object?.name ? kind + '@' + object.name : kind) + ' [' + pass + ']'
}

function wrap(backend, key, count, describe) {
  const original = backend[key]
  if (typeof original !== 'function' || original.__counted) return
  const counted = function (...args) {
    const start = realNow()
    try {
      return original.apply(this, args)
    } finally {
      compileStats.ms += realNow() - start
      compileStats[count]++
      if (describe) {
        compileStats.recent.push(describe(args[0]))
        if (compileStats.recent.length > RECENT) compileStats.recent.shift()
      }
    }
  }
  counted.__counted = true
  backend[key] = counted
}

/**
 * @param {{ backend?: object }} renderer
 */
export function trackCompiles(renderer) {
  const backend = renderer?.backend
  if (!backend) return compileStats
  wrap(backend, 'createProgram', 'programs')
  wrap(backend, 'createRenderPipeline', 'pipelines', label)
  wrap(backend, 'createComputePipeline', 'compute', () => 'compute')
  if (typeof window !== 'undefined') window.__LOMMEHOPP_COMPILES__ = compileStats
  return compileStats
}

/** Plain copy of the counters, for diffs across a scripted run. */
export function compileSnapshot() {
  const { programs, pipelines, compute, ms } = compileStats
  return { programs, pipelines, compute, ms }
}
