import { displayDetail, focusDetail } from './focus-detail.js'
import * as T from 'three/webgpu'
import { Fn, If, context, float, positionView, smoothstep, texture, uniform, uv, vec2, vec4 } from 'three/tsl'
import { miniatureDefocus, miniatureRadius } from './miniature.js'
import { primeDepthAttachment } from './metal-depth-stencil.js'

// Park, pond and village have native MSAA and no velocity pass. Store focus
// coverage in the spare alpha of opaque colour, avoiding both a second scene
// draw and Metal depth texture reads. Glass and particles keep their normal
// alpha blending, pulling the composite towards sharp with their opacity.
export function compactLens(renderer, tier, horizon, optics, focusMargin) {
  if (!tier) return { draw: (_, __, ___, picture) => picture(null), dispose() {} }
  // Only this target needs MSAA. Tier zero still multisamples its canvas.
  const frame = new T.RenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 })
  frame.texture.name = 'miniature'
  const colour = texture(frame.texture)
  const coating = optics?.(colour)
  const resolution = uniform(new T.Vector2())
  const subject = uniform(new T.Vector2())
  const depth = uniform(1)
  const aperture = uniform(0)
  const detail = uniform(1)
  const focus = new T.Vector3()
  // Horizon materials have custom fragment outputs so they bypass getOutput.
  for (const { material } of horizon.children) {
    if (material?.fragmentNode && material.depthWrite)
      material.fragmentNode = vec4(material.fragmentNode.rgb, 0)
  }
  const previous = renderer.contextNode
  renderer.contextNode = context({
    ...renderer.contextNode.value,
    getOutput(node, builder) {
      if (builder.material.transparent || builder.renderer.getRenderTarget() !== frame) return node
      return vec4(node.rgb, float(1).sub(miniatureDefocus(positionView.z.negate(), depth, focusMargin)))
    },
  })
  const taps = tier === 2 ? 14 : 8
  // RenderPipeline folds the renderer’s own output colour conversion into
  // this quad, avoiding a second full-resolution colour buffer and blit.
  const film = new T.RenderPipeline(
    renderer,
    Fn(() => {
      const st = uv()
      const centre = colour.sample(st).toVar()
      const radius = miniatureRadius(aperture, resolution, st.sub(subject))
        .mul(float(1).sub(centre.a)).toVar()
      const rgb = centre.rgb.toVar()
      If(radius.greaterThan(0.45), () => {
        const weight = float(1).toVar()
        // Uniform disc area. Don't pull a sharp edge onto the background.
        for (let i = 1; i <= taps; i++) {
          const a = i * 2.399963
          const r = Math.sqrt(i / taps)
          const offset = vec2(r * Math.cos(a), r * Math.sin(a)).mul(radius).div(resolution)
          const tap = colour.sample(st.add(offset)).toVar()
          const w = float(1).sub(smoothstep(0.07, 0.33, tap.a.sub(centre.a)))
          rgb.addAssign(tap.rgb.mul(w))
          weight.addAssign(w)
        }
        rgb.divAssign(weight)
      })
      // Skip all four detail samples behind the narrow focus band.
      if (coating || tier === 2) {
        If(centre.a.greaterThan(0.89), () => {
          rgb.assign(rgb.add(focusDetail(colour, st, centre, resolution, detail)).max(0))
        })
      }
      return vec4(coating ? coating.finish(rgb, st) : rgb, 1)
    })(),
  )
  function draw(camera, pivot, macro, picture) {
    camera.updateMatrixWorld()
    focus.copy(pivot).applyMatrix4(camera.matrixWorldInverse)
    depth.value = Math.max(camera.near, -focus.z)
    focus.applyMatrix4(camera.projectionMatrix)
    subject.value.set(focus.x * 0.5 + 0.5, 0.5 - focus.y * 0.5)
    aperture.value = macro
    renderer.getDrawingBufferSize(resolution.value)
    const { x, y } = resolution.value
    detail.value = (coating ? 0.26 : 0.18) * displayDetail(innerWidth, innerHeight, devicePixelRatio, x)
    if (x !== frame.width || y !== frame.height) {
      frame.setSize(x, y)
      primeDepthAttachment(renderer, frame)
    }
    try {
      picture(frame)
    } finally {
      renderer.setRenderTarget(null)
    }
    film.render()
  }
  function dispose() {
    renderer.contextNode = previous
    coating?.dispose()
    film.dispose()
    frame.dispose()
  }
  return { draw, dispose }
}
