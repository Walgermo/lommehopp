/**
 * The picture stage shared by every mode: how scene radiance becomes display
 * values (exposure, tone curve, vignette, grade). docs/picture-pipeline.md
 * lists what each mode still does on its own.
 *
 * Two families today:
 * - `film`: the lens pipelines (main game, Fjordrush) meter exposure, then
 *   apply a linear-toe / exponential-shoulder curve, a cos^4-like vignette
 *   and, in Fjordrush, a cool-shadow / warm-highlight grade.
 * - `aces`: Hytta and Skistua let the renderer apply ACES Filmic.
 * Pond, Triksparken and Krasj have no tone curve yet (`none`).
 */
import * as T from 'three/webgpu'
import { dot, exp, float, max, min, mix, smoothstep, vec3 } from 'three/tsl'

/** Per-mode picture parameters. Fields not used by a family are ignored. */
export const PICTURES = Object.freeze({
  main: Object.freeze({ curve: 'film', knee: 0.84, vignette: 0.21, vignetteFocal: 5.4, grade: null }),
  fjordrush: Object.freeze({ curve: 'film', knee: 0.84, vignette: 0.21, vignetteFocal: 5.4, grade: 'fjord' }),
  hytta: Object.freeze({ curve: 'aces', exposure: 1 }),
  skistua: Object.freeze({ curve: 'aces', exposure: 1.04 }),
  pond: Object.freeze({ curve: 'none' }),
  park: Object.freeze({ curve: 'none' }),
  krasj: Object.freeze({ curve: 'none' }),
})

export function picture(mode) {
  const p = PICTURES[mode]
  if (!p) throw new RangeError('unknown picture ' + mode)
  return p
}

/**
 * Identity below `knee`, then an exponential shoulder that approaches
 * 1 with unit slope at the knee (no visible kink).
 */
export function filmShoulder(col, knee = 0.84) {
  const span = 1 - knee
  return min(col, knee).add(float(span).mul(float(1).sub(exp(max(vec3(0), col.sub(knee)).mul(-1 / span)))))
}

/** Natural lens fall-off: (f / (f + r²))², blended in by `amount`. */
export function filmVignette(col, clip, amount = 0.21, focal = 5.4) {
  const k = float(focal).div(float(focal).add(dot(clip, clip)))
  return col.mul(mix(float(1), k.mul(k), amount))
}

/** Fjordrush grade: darker bright sky band, local contrast, cool toe, warm top. */
export function fjordGrade(col, st) {
  const light = dot(col, vec3(0.2126, 0.7152, 0.0722))
  let c = col.mul(float(1).sub(float(0.13).mul(smoothstep(0.58, 1, st.y)).mul(smoothstep(0.22, 0.86, light))))
  c = c.mul(float(1).add(float(0.33).mul(light.sub(0.42)).mul(float(1).sub(light))))
  c = c.add(vec3(0.002, 0.004, 0.007).mul(float(1).sub(smoothstep(0, 0.3, light))))
  return c.mul(mix(vec3(0.964, 1, 1.025), vec3(1.009, 0.998, 0.978), smoothstep(0.15, 0.84, light)))
}

/**
 * Renderer-side tone mapping for modes whose picture is the renderer's
 * output transform. Returns the parameters it applied.
 */
export function applyRendererPicture(renderer, mode) {
  const p = picture(mode)
  if (p.curve === 'aces') {
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = p.exposure
  } else {
    // Film curves run in the lens shader; `none` modes output linear-clipped.
    renderer.toneMapping = T.NoToneMapping
    renderer.toneMappingExposure = 1
  }
  return p
}
