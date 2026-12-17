// Run separately with node --test test/rush-snow-light.browser.mjs.
// Read the production GLSL in linear light on a single, flat sample.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { ShaderChunk } from 'three'
import { relief } from '../src/rush/snow-bed.js'
import { frozenLight, pisteLight } from '../src/rush/snow-light.js'

test('Powder scatters broadly while the cut wall, hardpack and ice reflect the sun in successively narrower arcs', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const fragment = `#version 300 es
    precision highp float;
    #define NUM_DIR_LIGHTS 1
    #define texture2D texture
    ${relief}
    ${ShaderChunk.common}
    ${frozenLight}
    uniform vec3 geometryViewDir;
    uniform float sun, ice, compressed, trackX;
    uniform vec3 vColor;
    out vec4 result;
    void main(){
      mat4 viewMatrix=mat4(1.);
      vec3 normal=vec3(0.,1.,0.);
      vec3 outgoingLight=vec3(0.);
      vec4 diffuseColor=vec4(.65);
      float crust=.5,rock=0.;
      IncidentLight directLight;
      directLight.color=vec3(sun);
      directLight.direction=vec3(-.8,.6,0.);
      ${pisteLight}
      result=vec4(outgoingLight*3.,1.);
      result.g=.5+heightOffset(vec2(trackX,.5))*10.;
    }
  `
  const { light: samples, wall } = await page.evaluate((source) => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const program = gl.createProgram()
    function attach(type, code) {
      const shader = gl.createShader(type)
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(program, shader)
    }
    attach(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(0.,0.,0.,1.); gl_PointSize=1.;}')
    attach(gl.FRAGMENT_SHADER, source)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.viewport(0, 0, 1, 1)
    const uniform = (name) => gl.getUniformLocation(program, name)
    // A 35 mm lip and a 20 mm cut in adjacent texels.
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    const data = new Uint8Array([0, 35, 0, 255, 20, 0, 0, 255])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    function sample(powder, pressure, ice, angle, sun = 1, trackX = 0.25) {
      gl.uniform1f(uniform('trackX'), trackX)
      gl.uniform1f(uniform('compressed'), pressure)
      gl.uniform1f(uniform('ice'), ice)
      gl.uniform1f(uniform('sun'), sun)
      gl.uniform3f(uniform('vColor'), ice, powder, 0)
      gl.uniform3f(uniform('geometryViewDir'), 0.8 * Math.cos(angle), 0.6, 0.8 * Math.sin(angle))
      gl.drawArrays(gl.POINTS, 0, 1)
      const pixel = new Uint8Array(4)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return pixel
    }
    const materials = [
      [1, 0, 0],
      [0, 0, 0],
      [1, 1, 0],
      [0, 0, 1],
    ]
    const light = materials.map((m) =>
      [0, 0.35, Math.PI].map((a) => sample(...m, a)[0] - sample(...m, a, 0)[0]),
    )
    const wall = Array.from({ length: 21 }, (_, i) => sample(0, 0, 0, 0, 0, 0.25 + i / 40)[1])
    return { light, wall }
  }, fragment)
  // The full depth remains, with no single jump between lip and cut.
  assert.ok(wall[0] > 210 && wall.at(-1) < 80)
  assert.ok(
    wall.slice(1).every((y, i) => y <= wall[i] && wall[i] - y < 24),
    JSON.stringify(wall),
  )
  const [powder, packed, cut, ice] = samples
  assert.ok(powder[1] > powder[2] + 10)
  assert.ok(cut[0] > packed[0] && ice[0] > cut[0])
  const width = samples.map(([peak, shoulder]) => shoulder / peak)
  assert.ok(width[0] > width[1] && width[1] > width[2] && width[2] > width[3], JSON.stringify(samples))
})
