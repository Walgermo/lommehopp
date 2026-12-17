import { toySky } from './toy-reflection.js'
import * as T from 'three'
import records from './sky.json'
import scatter from './scattering.glsl?raw'

export function makeSky(renderer) {
  const uniforms = {
    night: { value: 0 },
    weather: { value: new T.Vector3() },
    quality: { value: 1 },
    bounceTint: { value: new T.Color() },
    daylight: { value: new T.Vector3() },
    solar: { value: new T.Vector3() },
    lunar: { value: new T.Vector3() },
    radii: { value: new T.Vector2() },
    scatterMap: { value: null },
  }
  uniforms.toySky = toySky(renderer, uniforms)
  const maps = []
  function setNight(n, i = +n) {
    const { sun, moon } = records[i]
    uniforms.solar.value.fromArray(sun.dir)
    uniforms.lunar.value.fromArray(moon.dir)
    uniforms.radii.value.set(sun.radius, moon.radius)
    uniforms.daylight.value.fromArray((n ? moon : sun).dir)
    uniforms.night.value = +n
    if (!maps[i]) {
      const target = new T.WebGLRenderTarget(192, 96, { depthBuffer: false })
      const quad = new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.ShaderMaterial({
          uniforms: { lightDir: uniforms.daylight },
          fragmentShader: scatter,
          vertexShader: 'varying vec2 xy;void main(){xy=uv;gl_Position=vec4(position.xy,0.,1.);}',
        }),
      )
      const old = renderer.getRenderTarget()
      renderer.setRenderTarget(target)
      renderer.render(quad, new T.OrthographicCamera(-1, 1, 1, -1, 0, 2))
      renderer.setRenderTarget(old)
      quad.material.dispose()
      quad.geometry.dispose()
      maps[i] = target
    }
    uniforms.scatterMap.value = maps[i].texture
  }
  setNight(false)
  return { uniforms, setNight }
}
