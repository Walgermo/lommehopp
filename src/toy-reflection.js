import * as T from 'three'
import atmosphere from './atmosphere.glsl?raw'
import noise from './noise.glsl?raw'
import disks from './disks.glsl?raw'
import skyLight from './skylight.glsl?raw'
import reflection from './toy-reflection.glsl?raw'

// A single hemisphere map per world, refreshed only when the sky changes.
// The dome and this pass run the same shader. Freeze clouds at t=0 and leave
// the strong sun glint to the direct light. RGBA8 keeps filtering portable.
export function toySky(renderer, sky) {
  const target = new T.WebGLRenderTarget(128, 128, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      defines: { TOY_SKY: 1 },
      uniforms: { ...sky, seconds: { value: 0 }, domeRotation: { value: new T.Matrix3() } },
      vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=vec4(position,1.);}',
      fragmentShader: noise + atmosphere + disks + skyLight,
    }),
  )
  // Fjordrush disposes the render target with the rest of the dome.
  target.addEventListener('dispose', () => {
    quad.material.dispose()
    quad.geometry.dispose()
  })
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  return {
    value: null,
    snowNormal: { value: new T.Vector3(0, 1, 0) },
    capture(rotation = 0) {
      quad.material.uniforms.domeRotation.value.setFromMatrix4(new T.Matrix4().makeRotationY(-rotation))
      const old = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        renderer.render(quad, camera)
        this.value = target.texture
      } finally {
        renderer.setRenderTarget(old)
      }
    },
  }
}

export function reflectToy(shader, sky, trees) {
  shader.uniforms.toySky = sky
  shader.uniforms.snowNormal = sky.snowNormal
  let header = 'uniform sampler2D toySky; uniform vec3 snowNormal;\n'
  if (trees) {
    shader.uniforms.trees = trees
    header += '#define TOY_TREES\nuniform vec3 trees[6];\n'
  }
  shader.fragmentShader =
    header +
    shader.fragmentShader
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
      #ifdef USE_MAP
        // Roll off the direct highlight before adding the clearcoat so the
        // printed deck stays legible when the whole ski catches the sun.
        reflectedLight.directSpecular /= 1. + 3. * reflectedLight.directSpecular;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect /= 1. + 3. * clearcoatSpecularDirect;
        #endif
      #endif`,
      )
      .replace('#include <opaque_fragment>', reflection)
}
