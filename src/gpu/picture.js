/**
 * The picture stage shared by every mode: how scene-linear HDR radiance
 * becomes display values. docs/picture-pipeline.md describes the frame.
 *
 * One display transform for all modes and tiers:
 *
 *   scene-linear HDR (RGBA16F) → bloom mix → vignette → exposure (metered
 *   gain × mode exposure) → Khronos PBR Neutral → display grade → sRGB
 *
 * Curve: Khronos PBR Neutral (Khronos 3D Commerce, 2024; three's
 * NeutralToneMapping). It is linear through the mid-range (base colours and
 * suit/brand colours keep their authored values, like the alpine lens's old
 * identity-below-the-knee shoulder), compresses only the top 24 % with a
 * hue-preserving shoulder that desaturates towards white (sun glints on snow
 * go to neutral white instead of ACES's yellow/cyan skews) and has a small
 * toe. ACES-fitted would regrade every mode (contrast, hue shifts in the
 * saturated suits); AgX would desaturate the whole picture.
 *
 * Pipeline tiers (kvalitet/ultra, and every lens/compact-lens frame) run the
 * transform in their final full-screen pass. Direct-to-canvas draws (ytelse,
 * split-screen Fjordrush, Skistua) get the identical curve in-material via
 * `renderer.toneMapping = NeutralToneMapping` with a fixed exposure.
 */
import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  clamp,
  dot,
  exp,
  float,
  int,
  mix,
  neutralToneMapping,
  pow,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'

// Hytta's row, tuned against the wave-1 ACES reference (docs/picture-pipeline.md).
const HYTTA_EXPOSURE = 1.38
const HYTTA_CONTRAST = 1.3
const HYTTA_SATURATION = 0.9
const HYTTA_BLOOM = 0.04

/** The one display curve (three's tone mapping constant). */
export const DISPLAY_TONE_MAPPING = T.NeutralToneMapping
export const DISPLAY_CURVE = 'neutral'

const mode = (p) =>
  Object.freeze({ curve: DISPLAY_CURVE, vignette: 0, vignetteFocal: 5.4, contrast: 1, grade: null, ...p })

/**
 * Per-mode picture parameters, all on the one curve.
 * - exposure: scene-linear multiplier before the curve (the art direction
 *   of each mode's light rig; chosen so the mid-tones land where the old
 *   per-mode curve put them, see docs/picture-pipeline.md).
 * - meter: auto-exposure key / clamp for pipelines that meter (null = fixed).
 * - contrast: scene-linear contrast around mid-grey before the curve
 *   (`sceneContrast`, the grading contrast of UE/ACES workflows). Above 1 it
 *   deepens the toe and lifts the upper mid-tones; 1 = off.
 * - bloom: mix factor of the energy-conserving bloom (kvalitet/ultra).
 * - grade: 'fjord' or { saturation } applied in display space.
 */
export const PICTURES = Object.freeze({
  main: mode({
    exposure: 1.1,
    vignette: 0.21,
    meter: Object.freeze({ key: 0.495, nightKey: 0.113, min: 0.86, max: 1.22 }),
    bloom: 0.035,
  }),
  fjordrush: mode({
    exposure: 1.1,
    vignette: 0.21,
    grade: 'fjord',
    meter: Object.freeze({ key: 0.495, nightKey: 0.113, min: 0.86, max: 1.22 }),
    bloom: 0.035,
  }),
  // ACES (three) pre-scales by 1/0.6; the cabin's dusk keeps that level.
  // Contrast stands in for ACES's deep toe and mid-tone punch, which the
  // dim interior (firelight against dark timber) was graded on.
  hytta: mode({
    exposure: HYTTA_EXPOSURE,
    vignette: 0.42,
    contrast: HYTTA_CONTRAST,
    grade: Object.freeze({ saturation: HYTTA_SATURATION }),
    bloom: HYTTA_BLOOM,
  }),
  skistua: mode({ exposure: 1.4 }),
  pond: mode({ exposure: 1.12, bloom: 0.03 }),
  park: mode({ exposure: 1.12, bloom: 0.03 }),
  krasj: mode({ exposure: 1.12, bloom: 0.03 }),
})

export function picture(name) {
  const p = PICTURES[name]
  if (!p) throw new RangeError('unknown picture ' + name)
  return p
}

/**
 * Colour type for scene-linear targets: RGBA16F wherever the backend can
 * render to it (WebGPU always; WebGL2 with EXT_color_buffer_float or
 * EXT_color_buffer_half_float), 8-bit otherwise (highlights then clip).
 */
export function hdrType(renderer) {
  const backend = renderer?.backend
  if (!backend?.isWebGLBackend) return T.HalfFloatType
  const ext = backend.extensions
  const has = (name) => {
    try {
      return Boolean(ext?.has?.(name) || ext?.get?.(name))
    } catch {
      return false
    }
  }
  return has('EXT_color_buffer_float') || has('EXT_color_buffer_half_float') ? T.HalfFloatType : T.UnsignedByteType
}

/** Natural lens fall-off: (f / (f + r²))², blended in by `amount`. Scene-linear. */
export function filmVignette(col, clip, amount = 0.21, focal = 5.4) {
  if (!amount) return col
  const k = float(focal).div(float(focal).add(dot(clip, clip)))
  return col.mul(mix(float(1), k.mul(k), amount))
}

/** Fjordrush grade: darker bright sky band, local contrast, cool toe, warm top. Display space. */
export function fjordGrade(col, st) {
  const light = dot(col, vec3(0.2126, 0.7152, 0.0722))
  let c = col.mul(float(1).sub(float(0.13).mul(smoothstep(0.58, 1, st.y)).mul(smoothstep(0.22, 0.86, light))))
  c = c.mul(float(1).add(float(0.33).mul(light.sub(0.42)).mul(float(1).sub(light))))
  c = c.add(vec3(0.002, 0.004, 0.007).mul(float(1).sub(smoothstep(0, 0.3, light))))
  return c.mul(mix(vec3(0.964, 1, 1.025), vec3(1.009, 0.998, 0.978), smoothstep(0.15, 0.84, light)))
}

/** Display-space grade from the table entry. */
export function pictureGrade(col, st, p) {
  const g = p.grade
  if (!g) return col
  if (g === 'fjord') return fjordGrade(col, st)
  let c = col
  if (g.saturation !== undefined && g.saturation !== 1)
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, g.saturation)
  return c
}

/**
 * The display transform for a full-screen pass: scene-linear in, display-
 * linear out (the pass's output conversion encodes sRGB).
 *
 * @param {object} col scene-linear colour node (vec3)
 * @param {object} st film UV (0..1, y down)
 * @param {object} p `picture(mode)`
 * @param {{ gain?: object, grade?: boolean }} [options] metered gain node; grade off for callers
 *   that apply a per-frame grade themselves
 */
export function displayTransform(col, st, p, { gain = null, grade = true } = {}) {
  const clip = st.mul(2).sub(1)
  let c = filmVignette(col, clip, p.vignette, p.vignetteFocal)
  const exposure = gain ? gain.mul(p.exposure) : float(p.exposure)
  if (p.contrast !== undefined && p.contrast !== 1) {
    c = neutralToneMapping(sceneContrast(c.max(0).mul(exposure), p.contrast), float(1))
  } else c = neutralToneMapping(c.max(0), exposure)
  return grade ? pictureGrade(c, st, p) : c
}

/** Mid-grey the scene-linear contrast pivots on. */
export const CONTRAST_PIVOT = 0.18

/**
 * Scene-linear contrast: luminance Y → 0.18 · (Y / 0.18)^k, colour scaled by
 * the same factor (the power-around-mid-grey "Contrast" of UE's grading and
 * of ACES/OCIO looks, on luminance so hue and saturation stay where the
 * artists put them: a per-channel power would also saturate every colour
 * and turn bright fire pink once the curve desaturates its top). Mid-grey
 * stays put; darks go deeper and brights higher for k > 1.
 */
export function sceneContrast(col, k) {
  const y = dot(col, vec3(0.2126, 0.7152, 0.0722)).max(1e-5)
  return col.mul(pow(y.div(CONTRAST_PIVOT), float(k - 1)))
}

/**
 * Renderer state for a mode. `direct`: the frame is drawn straight to the
 * canvas, so the curve runs in-material (same curve, fixed exposure).
 * Otherwise a lens pass applies `displayTransform` and the renderer must not
 * tone map again.
 */
export function applyRendererPicture(renderer, name, { direct = true } = {}) {
  const p = picture(name)
  if (direct) {
    renderer.toneMapping = DISPLAY_TONE_MAPPING
    renderer.toneMappingExposure = p.exposure
  } else {
    renderer.toneMapping = T.NoToneMapping
    renderer.toneMappingExposure = 1
  }
  return p
}

/**
 * Run `draw` with the in-material display transform (direct-to-canvas paths).
 * Restores the renderer's previous tone mapping afterwards.
 */
export function withDirectPicture(renderer, name, draw) {
  const mapping = renderer.toneMapping,
    exposure = renderer.toneMappingExposure
  applyRendererPicture(renderer, name, { direct: true })
  try {
    return draw()
  } finally {
    renderer.toneMapping = mapping
    renderer.toneMappingExposure = exposure
  }
}

/** Metering tap layout (5 × 7 grid, centre-weighted by coverage). */
export const METER_TAPS = Object.freeze({ columns: 7, rows: 5, x0: 0.14, y0: 0.14, dx: 0.12, dy: 0.18 })

/**
 * Average-luminance auto exposure (log-average of 35 taps of the HDR scene,
 * key / geometric mean with a soft 0.27 power, clamped, temporally adapted
 * into a 1×1 RGBA16F ping-pong). `source(st)` returns scene-linear rgb.
 * `gain` is a node with the adapted gain (1 = no change).
 */
export function makeExposureMeter(renderer, source, { name = 'meter' } = {}) {
  const targets = [0, 1].map(() => new T.RenderTarget(1, 1, { depthBuffer: false, type: T.HalfFloatType }))
  targets.forEach((t, i) => (t.texture.name = name + i))
  const u = {
    history: texture(targets[0].texture),
    adapt: uniform(1),
    key: uniform(0.495),
    lo: uniform(0.86),
    hi: uniform(1.22),
  }
  const gainTexture = texture(targets[0].texture)
  const { columns, rows, x0, y0, dx, dy } = METER_TAPS
  const fragment = Fn(() => {
    const l = float(0).toVar()
    Loop({ start: int(0), end: int(rows), type: 'int', condition: '<' }, ({ i: j }) => {
      Loop({ start: int(0), end: int(columns), type: 'int', condition: '<' }, ({ i }) => {
        const st = vec2(x0, y0).add(vec2(float(i).mul(dx), float(j).mul(dy)))
        // Scene-linear float can carry stray negatives / NaN from a material;
        // one bad tap must not take the whole frame's exposure with it.
        const y = clamp(dot(source(st), vec3(0.2126, 0.7152, 0.0722)), 0, 64)
        l.addAssign(float(0.024).add(y).log())
      })
    })
    const gain = clamp(pow(u.key.div(exp(l.div(columns * rows))), 0.27), u.lo, u.hi)
    return vec4(mix(u.history.sample(vec2(0.5)).r, gain, u.adapt), 0, 0, 1)
  })()
  const pass = makeShaderQuad({ fragmentNode: fragment })
  pass.material.name = name
  let flip = 0,
    primed = false
  return {
    /** Adapted gain node (sample of the latest 1×1 result). */
    gain: gainTexture.sample(vec2(0.5)).r,
    /**
     * @param {{ key: number, min: number, max: number }} meter
     * @param {number} adapt 1 = jump to the metered value, else blend factor
     */
    update(meter, adapt) {
      u.key.value = meter.key
      u.lo.value = meter.min
      u.hi.value = meter.max
      u.adapt.value = primed ? adapt : 1
      u.history.value = targets[flip].texture
      flip = 1 - flip
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(targets[flip])
      pass.render(renderer)
      renderer.setRenderTarget(previous)
      gainTexture.value = targets[flip].texture
      primed = true
    },
    reset() {
      primed = false
    },
    dispose() {
      for (const t of targets) t.dispose()
      pass.dispose()
    },
  }
}
