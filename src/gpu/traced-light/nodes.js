/**
 * Shader side of traced light.
 *
 * The light chart holds the kept ray hits (see `trace.js`). Lit materials
 * read it at their world position: one filtered lookup instead of a trace
 * per pixel per frame. It enters the lit pass through the renderer's
 * context hooks, so no material is touched:
 *
 * - getShadow: far sun shadows. Inside the shadow cascades the shadow maps
 *   own the sun (sharper than a chart texel); the traced visibility fades in
 *   where they end, as distance-field shadows do beyond the cascades in
 *   Unreal. Only the key light is affected, never the head lamp.
 * - getAO: sky visibility, the large-scale occlusion screen AO cannot see
 *   (a gully, the lee of a ridge, under a pine).
 * - getGI: sunlight bounced off lit snow, added to irradiance.
 */
import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  Break,
  If,
  float,
  int,
  vec2,
  vec3,
  uniform,
  texture,
  positionWorld,
  positionView,
  max,
  min,
  mix,
  smoothstep,
} from 'three/tsl'
import { BOUNCE_GAMMA, SUN_TAN } from './trace.js'

/** Width (world units) over which kept light fades out at the chart's border. */
export const CHART_EDGE = 8

/** Height above the snow over which the ground's kept sun and sky hits stop applying. */
export const KEPT_HEIGHT = [0.5, 2.5]

/**
 * A chart of the right size with nothing traced yet: everything open, no
 * bounce. The hooks are installed with it at load, so the shaders that read
 * the chart compile with all the others and not when the first trace lands.
 */
export function blankLightChart({ width, depth }, texel = 0.25) {
  const data = new Uint8Array(width * depth * 4)
  for (let k = 0; k < data.length; k += 4) data[k] = data[k + 1] = 255
  return { data, width, depth, minX: 0, minS: 0, texel, low: 0, span: 1 }
}

/** RGBA8 light chart as a filterable texture, with the uniforms that place it in the world. */
export function lightChartTexture(light) {
  const tex = new T.DataTexture(light.data, light.width, light.depth, T.RGBAFormat, T.UnsignedByteType)
  tex.magFilter = tex.minFilter = T.LinearFilter
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping
  tex.colorSpace = T.NoColorSpace
  tex.needsUpdate = true
  const frame = chartFrame(light)
  return {
    tex,
    map: texture(tex),
    // xy: chart origin (minX, minS), zw: 1 / extent in x and s.
    frame: uniform(frame.clone()),
    // 0 turns traced light off (fade-in, no light above the horizon) without a recompile.
    weight: uniform(1),
    // View distance where the sun's shadow maps end: x start of the hand-over, y its end.
    shadowFar: uniform(new T.Vector2(0, 0.001)),
    // Irradiance of fully sunlit snow seen over the whole hemisphere (sun colour x intensity x snow albedo).
    bounceLight: uniform(new T.Color(0, 0, 0)),
    // Ground height coding of the alpha channel: x lowest ground, y span.
    heights: uniform(new T.Vector2(light.low ?? 0, light.span ?? 1)),
    /** Swap in a chart of the same size (the window moved or the sun did). */
    update(next) {
      if (next.width !== tex.image.width || next.depth !== tex.image.height)
        throw new RangeError('Light chart size changed')
      if (next.data !== tex.image.data) tex.image.data.set(next.data)
      tex.needsUpdate = true
      this.frame.value.copy(chartFrame(next))
      this.heights.value.set(next.low ?? 0, next.span ?? 1)
    },
    dispose() {
      tex.dispose()
    },
  }
}

function chartFrame({ minX, minS, width, depth, texel }) {
  // Texel centres sit on the sample points, so shift by half a texel.
  return new T.Vector4(minX - texel / 2, minS - texel / 2, 1 / (width * texel), 1 / (depth * texel))
}

/** Chart uv of a world position (world z is -s). */
export const chartUV = (frame, world = positionWorld) =>
  vec2(world.x, world.z.negate()).sub(frame.xy).mul(frame.zw)

/** Kept hits at this fragment: x sun visibility, y sky visibility, z bounced sunlight (linear). */
export function keptLight(chart, world = positionWorld) {
  const uv = chartUV(chart.frame, world)
  // Distance to the nearest border in world units, for a seamless edge.
  const border = min(
    min(uv.x, float(1).sub(uv.x)).div(chart.frame.z),
    min(uv.y, float(1).sub(uv.y)).div(chart.frame.w),
  )
  const kept = chart.map.sample(uv)
  const linear = vec3(kept.x, kept.y, kept.z.pow(BOUNCE_GAMMA))
  // The hits were traced from the snow. A fragment well above it (a pine's
  // crown, a rider in the air) is not under what shades the snow below, so
  // sun and sky open up with height. 8-bit ground height is good to about
  // a third of a unit, hence the half-unit start.
  const above = world.y.sub(chart.heights.x.add(kept.w.mul(chart.heights.y)))
  const grounded = float(1).sub(smoothstep(KEPT_HEIGHT[0], KEPT_HEIGHT[1], above))
  const here = vec3(mix(float(1), linear.x, grounded), mix(float(1), linear.y, grounded), linear.z)
  // Outside the chart, and with weight 0, everything is open and nothing bounces.
  return mix(vec3(1, 1, 0), here, smoothstep(0, CHART_EDGE, border).mul(chart.weight))
}

/** Should a material's lit pass receive kept light? Same rule as screen AO. */
export function receivesKeptLight(material) {
  return Boolean(
    material &&
    material.lights !== false &&
    !material.isMeshBasicNodeMaterial &&
    !material.transparent &&
    material.depthWrite !== false,
  )
}

/**
 * Chain the three hooks into a renderer context value (see `addRenderContext`).
 *
 * @param {object} value the context value so far
 * @param {ReturnType<typeof lightChartTexture>} chart
 * @param {{ sun: import('three/webgpu').Light, parts?: { sun?: boolean, sky?: boolean, bounce?: boolean } }} options
 *   the key light the sun trace was made for; `parts` leaves single hooks out (A/B)
 */
export function keptLightContext(value, chart, { sun, parts = {} }) {
  const kept = keptLight(chart)
  const hooks = { ...value }
  if (parts.sun !== false)
    hooks.getShadow = (lightNode, builder) => {
      const inner = value.getShadow
        ? value.getShadow(lightNode, builder)
        : (lightNode.shadowColorNode ?? lightNode.colorNode)
      if (lightNode.light !== sun || !receivesKeptLight(builder.material)) return inner
      const beyond = smoothstep(chart.shadowFar.x, chart.shadowFar.y, positionView.z.negate())
      return inner.mul(mix(float(1), kept.x, beyond))
    }
  if (parts.sky !== false)
    hooks.getAO = (aoNode, builder) => {
      const inner = value.getAO ? value.getAO(aoNode, builder) : aoNode
      if (!receivesKeptLight(builder.material)) return inner
      return inner ? inner.mul(kept.y) : kept.y
    }
  if (parts.bounce !== false)
    hooks.getGI = (giNode, builder) => {
      const inner = value.getGI ? value.getGI(giNode, builder) : giNode
      if (!receivesKeptLight(builder.material)) return inner
      // The lighting models multiply all indirect diffuse by the AO; the bounce
      // already accounts for what it can see, so cancel the kept sky term
      // (the same correction as three's builtinGIContext).
      const gi = chart.bounceLight.mul(kept.z).div(kept.y.max(0.05))
      return inner ? inner.add(gi) : gi
    }
  return hooks
}

/**
 * Per-pixel cone trace against the height chart (R: top height as float).
 * Mirrors `traceSun` step for step. Not wired in: the kept chart is the
 * shipping path; this is for receivers that want a pixel-exact answer.
 */
export function tracedSunNode(
  heightMap,
  frame,
  texel,
  high,
  sunDir,
  { steps = 32, sunTan = SUN_TAN, bias = 0.02 } = {},
) {
  return Fn(([world]) => {
    const dir = vec3(sunDir.x, sunDir.y, sunDir.z.negate())
    const origin = vec3(world.x, world.y, world.z.negate())
    const open = float(1).toVar()
    const t = float(texel).mul(0.5).toVar()
    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, () => {
      const p = origin.add(dir.mul(t))
      const uv = p.xz.sub(frame.xy).mul(frame.zw)
      If(
        p.y
          .greaterThan(high)
          .or(uv.x.lessThan(0))
          .or(uv.y.lessThan(0))
          .or(uv.x.greaterThan(1))
          .or(uv.y.greaterThan(1)),
        () => {
          Break()
        },
      )
      const clear = p.y.add(bias).sub(heightMap.sample(uv).x)
      open.assign(min(open, float(0.5).add(clear.div(t.mul(2 * sunTan)))))
      If(open.lessThanEqual(0), () => {
        Break()
      })
      t.addAssign(max(float(texel).mul(0.5), clear.mul(0.5)))
    })
    return dir.y.greaterThan(0).select(max(open, 0), float(0))
  })
}
