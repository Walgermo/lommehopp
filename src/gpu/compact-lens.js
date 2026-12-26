import { displayDetail, focusDetail } from './focus-detail.js'
import * as T from 'three/webgpu'
import { Fn, If, float, mix, select, texture, uniform, uv, vec4 } from 'three/tsl'
import { BOKEH_TAPS, BOKEH_TAPS_LIVE, makeBokeh } from './bokeh.js'
import { blurLimit, miniatureCoC, miniatureDefocus, pullRoute, routeBlur } from './miniature.js'
import { primeDepthAttachment } from './metal-depth-stencil.js'
import { filmDistance, makeViewZTarget, unpackViewZ, viewZSamples, withTargetScope } from './view-z-mrt.js'
import { cutoutMode, setCutoutCoverage } from './cutout.js'
import { cameraCut, installScreenAO, makeScreenAO } from './screen-ao.js'
import { separateBlending } from './transparent-focus.js'
import { makeBloom } from './bloom.js'
import { displayTransform, hdrType, makeExposureMeter, picture as pictureOf, withDirectPicture } from './picture.js'
import { pageSearch, renderFeatures } from '../graphics.js'

/**
 * The lens of the compact modes (Vannsklie, Triksparken, Krasj, Hytta): the
 * same frame as the alpine lens (src/lens.js), minus its weather effects.
 *
 * One scene draw fills a scene-linear RGBA16F colour and the packed view-Z
 * (src/gpu/view-z-mrt.js) of a 4× MSAA target. The final pass reads view-Z
 * for the miniature depth of field, mixes the shared HDR bloom, meters
 * exposure where the mode asks for it and applies the one display transform
 * (src/gpu/picture.js). With view-Z available the shared realism features
 * work here too: coverage cut-outs (src/gpu/cutout.js) and screen AO on
 * indirect light (src/gpu/screen-ao.js), per `renderFeatures(tier)`.
 *
 * Transparent effects choose their focus (src/gpu/transparent-focus.js):
 * flames, sparks and spray flagged 'after-dof' draw into a third, premultiplied
 * attachment that is composited over the blurred frame (separate
 * translucency), glass flagged 'own' pulls view-Z towards its own distance.
 *
 * The draw callback receives `frame` and its packed view-Z texture. MRT, coverage
 * and AO follow the render target (`withTargetScope`), so mirrors, captures
 * and shadow maps the callback draws on the way keep their own state.
 *
 * Tier 0 draws straight to the canvas with the same curve in-material.
 *
 * @param {import('three/webgpu').Renderer} renderer
 * @param {number} tier
 * @param {import('three/webgpu').Object3D} _horizon kept for call compatibility
 * @param {string} mode picture table entry (src/gpu/picture.js)
 * @param {number} [focusMargin]
 */
export function compactLens(renderer, tier, _horizon, mode = 'pond', focusMargin) {
  const look = pictureOf(mode)
  if (!tier) {
    return { draw: (_, __, ___, picture) => withDirectPicture(renderer, mode, () => picture(null)), dispose() {} }
  }
  // The final pass applies the curve; the renderer must not tone map again.
  renderer.toneMapping = T.NoToneMapping
  renderer.toneMappingExposure = 1
  const features = renderFeatures(tier, { search: pageSearch() })
  const pass = makeViewZTarget({
    colour: 'miniature',
    viewZ: 'miniatureViewZ',
    samples: viewZSamples(renderer, 4),
    type: hdrType(renderer),
    transparents: true,
    // Without per-attachment blending the layer cannot blend; 'after-dof'
    // effects then fall back to alpha-weighted view-Z.
    translucency: separateBlending(renderer) ? 'miniatureLayer' : undefined,
  })
  if (pass.target.samples) {
    pass.target.resolveDepthBuffer = false
    // Keep the depth: modes draw the sky and then the scene in separate passes,
    // and the second pass loads it. With false, three makes it a transient
    // attachment, which WebGPU only allows to be cleared (Hytta went black).
    pass.target.storeMultisampledDepthBuffer = true
  }
  const frame = pass.target
  const colour = texture(pass.colour)
  const layer = pass.translucency ? texture(pass.translucency) : null
  // The after-DOF layer over a (blurred) scene colour: premultiplied "over".
  const overLayer = (rgb, st) => {
    if (!layer) return rgb
    const t = layer.sample(st)
    return rgb.mul(float(1).sub(t.a.clamp(0, 1))).add(t.rgb)
  }
  const composite = (st) => overLayer(colour.sample(st).rgb, st)
  const distance = texture(pass.viewZ)
  const resolution = uniform(new T.Vector2())
  const subject = uniform(new T.Vector2())
  const depth = uniform(1)
  const aperture = uniform(0)
  const ahead = uniform(0)
  const detail = uniform(1)
  const far = uniform(5700)
  const bloomMix = uniform(0)
  const focus = new T.Vector3()
  const cutouts = cutoutMode({ enabled: features.cutoutCoverage, samples: frame.samples })
  if (renderer.domElement?.dataset) {
    renderer.domElement.dataset.lensSamples = String(frame.samples)
    renderer.domElement.dataset.lensCutouts = cutouts
  }

  // Focus (1 = sharp) from the packed distance; sky / background is far.
  const sharpness = (st) => {
    const z = unpackViewZ(distance.sample(st))
    const d = select(z.greaterThan(0.001), z, far).toVar()
    const blur = miniatureDefocus(d, depth, focusMargin)
    return float(1).sub(select(d.greaterThan(depth), blur.mul(routeBlur(d.sub(depth), ahead)), blur))
  }
  // Gathered near and far blur (src/gpu/bokeh.js), before the after-DOF layer.
  const bokeh = makeBokeh(renderer, {
    scene: (st) => colour.sample(st).rgb,
    distance: (st) => filmDistance(distance.sample(st), far),
    coc: (d, st) => miniatureCoC(d, depth, aperture, resolution, st.sub(subject), { margin: focusMargin, ahead }),
    taps: BOKEH_TAPS[tier],
    name: 'miniatureBokeh',
  })
  // Meter and bloom see the whole picture, flames included.
  const meter = look.meter ? makeExposureMeter(renderer, composite, { name: 'miniatureMeter' }) : null
  const bloom = features.bloom ? makeBloom(renderer, composite, { name: 'miniatureBloom' }) : null
  const sharpen = tier === 2 || mode === 'hytta'
  // RenderPipeline folds the renderer’s own output colour conversion into
  // this quad, avoiding a second full-resolution colour buffer and blit.
  const film = new T.RenderPipeline(
    renderer,
    Fn(() => {
      const st = uv()
      const centre = colour.sample(st).toVar()
      const sharp = sharpness(st).toVar()
      const rgb = centre.rgb.toVar()
      // Skip all four detail samples behind the narrow focus band.
      if (sharpen) {
        If(sharp.greaterThan(0.89), () => {
          rgb.assign(rgb.add(focusDetail(colour, st, centre, resolution, detail, sharp)).max(0))
        })
      }
      If(aperture.greaterThan(0), () => {
        rgb.assign(bokeh.resolve(rgb, st))
      })
      rgb.assign(overLayer(rgb, st))
      if (bloom) rgb.assign(mix(rgb, bloom.sample(st), bloomMix))
      return vec4(displayTransform(rgb, st, look, { gain: meter?.gain ?? null }), 1)
    })(),
  )

  // Screen AO for the next frame's indirect light, from this target's view-Z.
  const ao = features.ao ? makeScreenAO(renderer, { name: 'miniatureAO' }) : null
  const removeAO = ao ? installScreenAO(renderer, ao) : null
  const aoView = new T.Matrix4(),
    aoProjection = new T.Matrix4()
  let aoFrame = false
  const previousMRT = renderer.getMRT()
  const scope = {
    enter() {
      renderer.setMRT(pass.mrt)
      setCutoutCoverage(cutouts === 'coverage')
      ao?.setActive(true)
    },
    leave() {
      renderer.setMRT(previousMRT)
      setCutoutCoverage(false)
      ao?.setActive(false)
    },
  }
  let last = -1
  const clock = () => (typeof performance === 'undefined' ? 0 : performance.now() / 1000)
  const meterParams = { ...look.meter }

  // `route`: units beyond the toy the player must read; 0 for a plain lens.
  function draw(camera, pivot, macro, picture, route = 0) {
    camera.updateMatrixWorld()
    focus.copy(pivot).applyMatrix4(camera.matrixWorldInverse)
    depth.value = Math.max(camera.near, -focus.z)
    focus.applyMatrix4(camera.projectionMatrix)
    subject.value.set(focus.x * 0.5 + 0.5, 0.5 - focus.y * 0.5)
    aperture.value = macro
    const now = clock()
    ahead.value = pullRoute(ahead.value, route, last < 0 ? 0 : now - last)
    far.value = camera.far
    renderer.getDrawingBufferSize(resolution.value)
    const { x, y } = resolution.value
    detail.value = (mode === 'hytta' ? 0.26 : 0.18) * displayDetail(innerWidth, innerHeight, devicePixelRatio, x)
    if (x !== frame.width || y !== frame.height) {
      frame.setSize(x, y)
      primeDepthAttachment(renderer, frame)
      aoFrame = false
    }
    // The target still holds the previous frame: estimate its AO first.
    if (aoFrame && cameraCut(aoView, camera)) aoFrame = false
    if (ao && aoFrame) ao.update(pass.viewZ, aoView, aoProjection, features.ao)
    else ao?.invalidate()
    try {
      withTargetScope(renderer, frame, scope, () => picture(frame, pass.viewZ))
    } finally {
      renderer.setRenderTarget(null)
    }
    aoView.copy(camera.matrixWorldInverse)
    aoProjection.copy(camera.projectionMatrix)
    aoFrame = Boolean(ao)
    if (meter) {
      const dt = now - last
      meter.update(meterParams, last < 0 || dt <= 0 ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 3.4))
    }
    last = now
    bloomMix.value = bloom ? look.bloom : 0
    bloom?.render()
    // As in src/lens.js: only the wider iris of a close shot needs every sample.
    if (macro > 0) bokeh.render(blurLimit(macro, x, y), (macro > 0.018 ? BOKEH_TAPS : BOKEH_TAPS_LIVE)[tier])
    film.render()
  }
  function dispose() {
    removeAO?.()
    ao?.dispose()
    meter?.dispose()
    bloom?.dispose()
    bokeh.dispose()
    film.dispose()
    pass.dispose()
  }
  return { draw, dispose }
}
