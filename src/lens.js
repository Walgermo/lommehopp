import noise from './noise.glsl?raw'
import * as T from 'three'
import { makeEdgeSpray } from './edge-spray.js'
import shutter from './shutter.glsl?raw'
import shafts from './shafts.glsl?raw'
import meter from './meter.glsl?raw'

// Rolling, world-aligned bed. Split 16-bit local elevation into two
// channels for bilinear filtering even on devices without float filtering.
function hollowMap(terrain) {
  const w = 64,
    data = new Uint8Array(w * w * 4)
  const tex = new T.DataTexture(data, w, w)
  tex.magFilter = tex.minFilter = T.LinearFilter
  const origin = new T.Vector3(Infinity, 0, 0)
  function sample(x, s) {
    x = 32 * Math.round(x / 32)
    s = 32 * Math.round(s / 32)
    if (origin.x === x && origin.z === s) return
    const h = terrain.height
    origin.set(x, h(x, s), s)
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const a = x + i * 2 - 63,
          b = s + j * 2 - 63
        const y = h(a, b),
          k = (j * w + i) * 4
        const code = T.MathUtils.clamp(Math.round((y - origin.y + 128) * 255), 0, 65535)
        data[k] = code >> 8
        data[k + 1] = code & 255
        const curve = (h(a, b - 7) + h(a, b + 7) + h(a - 7, b) + h(a + 7, b)) * 0.25 - y
        data[k + 2] = Math.round(255 * T.MathUtils.smoothstep(curve, 0.025, 0.72))
        data[k + 3] = Math.round(255 * T.MathUtils.smoothstep(-curve, 0.055, 0.84))
      }
    tex.needsUpdate = true
  }
  return { tex, origin, sample }
}
export function makeLens(renderer, mobile, terrain) {
  const spray = makeEdgeSpray()
  const size = new T.Vector2()
  const target = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  const fog = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const meters = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { depthBuffer: false }))
  const view = new T.Matrix4(),
    prev = new T.Matrix4(),
    focus = new T.Vector3()
  const bed = hollowMap(terrain)
  const u = { hollows: { value: bed.tex }, bedCentre: { value: bed.origin }, windTime: { value: 0 } }
  for (const k of [
    'fjordFilm',
    'frame',
    'deviceDepth',
    'resolution',
    'subject',
    'backProject',
    'exposure',
    'tunnel',
    'aspect',
    'inverseVP',
    'shadowVP',
    'shadowDepth',
    'origin',
    'source',
    'axis',
    'weather',
    'night',
    'quality',
    'sunTint',
    'mist',
    'history',
    'adapt',
    'gain',
    'focal',
    'aperture',
    'focusDepth',
    'sunUV',
    'movement',
    'splash',
    'edgeSpray',
    'clock',
  ])
    u[k] = { value: null }
  u.resolution.value = size
  u.frame.value = target.texture
  u.deviceDepth.value = target.depthTexture
  u.mist.value = fog.texture
  for (const k of ['subject', 'movement']) u[k].value = new T.Vector2()
  for (const k of ['axis', 'sunUV', 'sunTint']) u[k].value = new T.Vector3()
  for (const k of ['backProject', 'inverseVP']) u[k].value = new T.Matrix4()
  const plane = new T.PlaneGeometry(2, 2)
  const pass = (fragmentShader) =>
    new T.Mesh(
      plane,
      new T.ShaderMaterial({
        uniforms: u,
        depthTest: false,
        depthWrite: false,
        fragmentShader,
        vertexShader: 'varying vec2 tex;void main(){tex=uv;gl_Position=vec4(position.xy,0.,1.);}',
      }),
    )
  const film = pass(shutter),
    air = pass(noise + shafts),
    adapt = pass(meter)
  const flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  let last = -1,
    quality = -1,
    light,
    flip = 0
  renderer.info.autoReset = false
  return (scene, camera, subject, now, intensity, options) => {
    const { tier, lamp, sun, sky, macro, splash, clock } = options
    u.edgeSpray.value = spray(tier && !options.paused ? options.sprayRider : null, clock, options.firstPerson)
    renderer.info.reset()
    const dt = now - last
    if (tier === 0 && intensity === 0 && !options.paused) {
      last = -1
      renderer.render(scene, camera)
      return
    }
    if (tier !== quality) {
      quality = tier
      target.dispose()
      target.samples = Math.min(
        renderer.capabilities.maxSamples,
        tier === 2 ? 4 : tier === 1 && !mobile ? 2 : 0,
      )
      last = -1
    }
    renderer.getDrawingBufferSize(size)
    target.setSize(size.x, size.y)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    focus.copy(subject)
    focus.y += 0.58
    focus.applyMatrix4(camera.matrixWorldInverse)
    u.focusDepth.value = Math.max(1, -focus.z)
    focus.applyMatrix4(camera.projectionMatrix)
    u.movement.value.copy(u.subject.value)
    u.subject.value.set(focus.x * 0.5 + 0.5, focus.y * 0.5 + 0.5)
    u.movement.value.sub(u.subject.value)
    u.aspect.value = camera.aspect
    u.focal.value = camera.projectionMatrix.elements[5] * 0.5
    u.aperture.value = tier || options.paused ? macro : 0
    u.quality.value = tier
    u.fjordFilm.value = !!options.fjordFilm
    u.splash.value = splash
    u.clock.value = clock
    u.exposure.value = last >= 0 && dt > 0 && dt < 0.09 ? intensity * Math.min(0.76, 0.009 / dt) : 0
    u.tunnel.value = u.exposure.value > 0 ? intensity * T.MathUtils.smoothstep(options.tunnelSpeed ?? 0, 13, 25) : 0
    u.inverseVP.value.copy(view).invert()
    u.backProject.value.copy(u.inverseVP.value).premultiply(prev)
    prev.copy(view)
    u.weather.value = sky.weather.value
    u.night.value = sky.night.value
    if (tier) {
      bed.sample(camera.position.x, -camera.position.z)
      u.windTime.value = options.windTime
      const key = lamp.visible ? lamp : sun
      u.shadowVP.value = key.shadow.matrix
      u.shadowDepth.value = key.shadow.map.depthTexture
      u.origin.value = camera.position
      u.source.value = key.position
      if (lamp.visible) u.axis.value.subVectors(lamp.target.position, lamp.position).normalize()
      else u.axis.value.copy(sky.daylight.value)
      u.sunTint.value.copy(sun.color).multiplyScalar(sun.intensity * 0.24)
      u.sunUV.value.copy(camera.position).addScaledVector(sky.solar.value, 3000).project(camera)
      u.sunUV.value.multiplyScalar(0.5).addScalar(0.5)
      const ratio = tier === 2 ? 3 : 5
      fog.setSize(Math.ceil(size.x / ratio), Math.ceil(size.y / ratio))
      renderer.setRenderTarget(fog)
      renderer.render(air, flat)
      u.adapt.value = last < 0 || light !== key || dt <= 0 ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 3.4)
      light = key
      u.history.value = meters[flip].texture
      flip = 1 - flip
      renderer.setRenderTarget(meters[flip])
      renderer.render(adapt, flat)
      u.gain.value = meters[flip].texture
    }
    last = options.paused ? -1 : now
    renderer.setRenderTarget(null)
    renderer.render(film, flat)
  }
}
