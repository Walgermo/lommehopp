/**
 * The lens composites the sky behind the scene using scene alpha. Its direct
 * path draws the dome first.
 * Coast/summit/fjord stay in the main depth-bearing scene; Metal depthStencil
 * format is guaranteed by patchMetalDepthStencilFormat (LOM-29). The dome
 * itself is kept apart with layers (SKY_DOME_LAYER).
 */
import * as T from 'three/webgpu'
import {
  Fn,
  exp,
  float,
  length,
  max,
  min,
  mix,
  select,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'

const _sun = new T.Vector3()
const _fwd = new T.Vector3()

/**
 * The depthless sky dome lives on its own layer. Cameras only see layer 0 by
 * default, so every depth-bearing pass (scene, mirror, SSR, shadows) skips it
 * without touching visibility, and a sky capture just switches the camera to
 * this layer instead of walking the scene graph each frame.
 */
export const SKY_DOME_LAYER = 31
const skyDomes = new Set()

/**
 * Forget the sky domes under `root` when its world is disposed. The set holds
 * strong references, so a dome left behind would keep the whole old world
 * (terrain, materials, uniforms) alive through `parent`.
 */
export function releaseSkyDomes(root) {
  for (const mesh of skyDomes) if (inScene(mesh, root)) skyDomes.delete(mesh)
}

/** Move a sky dome mesh onto SKY_DOME_LAYER. Idempotent. */
export function markSkyDome(mesh) {
  mesh.layers.set(SKY_DOME_LAYER)
  mesh.visible = true
  skyDomes.add(mesh)
  return mesh
}

// Groups and lights must stay in the scene. Points, lines and sprites are
// independent drawables in Three, so an isMesh check alone leaks FX into sky.
export function isSceneDrawable(object) {
  return Boolean(object?.isMesh || object?.isPoints || object?.isLine || object?.isSprite)
}

function inScene(object, scene) {
  for (let node = object; node; node = node.parent) if (node === scene) return true
  return false
}

/** Visit the marked sky domes under `scene` (no scene traversal). */
export function forEachSkyDomeMesh(scene, fn) {
  if (!scene) return
  for (const mesh of skyDomes) {
    if (!mesh.parent) skyDomes.delete(mesh)
    else if (inScene(mesh, scene)) fn(mesh)
  }
}

/** Let `camera` see the sky dome as well as the scene for the duration of `fn`. */
export function withSkyDome(camera, fn) {
  const mask = camera.layers.mask
  camera.layers.enable(SKY_DOME_LAYER)
  try {
    return fn()
  } finally {
    camera.layers.mask = mask
  }
}

/**
 * Depthless sky-only capture: `camera` sees SKY_DOME_LAYER alone until
 * endDepthlessSkyCapture. Lights stay on layer 0, so no shadow map renders.
 * @param {import('three').Object3D} scene
 * @param {import('three').Camera} camera
 */
export function beginDepthlessSkyCapture(scene, camera) {
  const token = { camera, mask: camera.layers.mask }
  camera.layers.set(SKY_DOME_LAYER)
  return token
}

/** @param {{ camera: import('three').Camera, mask: number }} token */
export function endDepthlessSkyCapture(token) {
  if (!token) return
  token.camera.layers.mask = token.mask
}

/**
 * Depthless sky RT + fullscreen blit for pond/canvas paths without lens film.
 */
export function makeAtmospherePass() {
  // Pond has no lens film. Keep sky radiance above 1 so the blit can roll the
  // HG core off instead of clipping a white ball into the 8-bit capture.
  const target = new T.RenderTarget(1, 1, {
    type: T.HalfFloatType,
    colorSpace: T.SRGBColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
  })
  target.texture.name = 'skyDepthless'
  const map = texture(target.texture)
  const skyAlpha = uniform(1)
  const sunUV = uniform(new T.Vector3(0.5, 0.2, 0))
  const aspect = uniform(1)
  const quad = makeShaderQuad({
    fragmentNode: Fn(() => {
      const sky = map.sample(uv()).rgb
      // Same shoulder as the alpine lens, so the pond sky keeps a disc instead of a blown core.
      const lit = min(sky, 0.84)
        .add(float(0.16).mul(float(1).sub(exp(max(vec3(0), sky.sub(0.84)).mul(-6.25)))))
        .toVar()
      const dSun = length(uv().sub(sunUV.xy).mul(vec2(aspect, 1)))
      // Readable cream core. The old dark limb (0.017–0.032) read as a gray iris.
      const core = float(1).sub(smoothstep(float(0.01), float(0.017), dSun))
      const halo = exp(dSun.mul(-48)).mul(float(1).sub(core))
      lit.assign(mix(lit, vec3(1.0, 0.94, 0.78), core.mul(sunUV.z)))
      lit.addAssign(vec3(0.22, 0.14, 0.05).mul(halo).mul(sunUV.z))
      return vec4(lit, skyAlpha)
    })(),
  })
  const size = new T.Vector2()

  return {
    get texture() {
      return target.texture
    },
    /**
     * @param {import('three').WebGPURenderer} renderer
     * @param {import('three').Object3D} scene
     * @param {import('three').Camera} camera
     */
    capture(renderer, scene, camera) {
      renderer.getDrawingBufferSize(size)
      if (target.width !== size.x || target.height !== size.y) {
        target.setSize(size.x, size.y)
      }
      if (typeof renderer.initRenderTarget === 'function') {
        renderer.initRenderTarget(target)
      }
      const token = beginDepthlessSkyCapture(scene, camera)
      const prev = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        map.value = target.texture
      } finally {
        endDepthlessSkyCapture(token)
        renderer.setRenderTarget(prev)
      }
    },
    /**
     * @param {import('three').WebGPURenderer} renderer
     * @param {{ clear?: boolean, focus?: boolean }} [opts]
     */
    blit(renderer, opts = {}) {
      const clear = opts.clear !== false
      skyAlpha.value = opts.focus ? 0 : 1
      const prev = renderer.autoClear
      try {
        renderer.autoClear = clear
        map.value = target.texture
        quad.render(renderer)
      } finally {
        renderer.autoClear = prev
      }
    },
    /**
     * Pond has no lens punch. After the sky shoulder, the blit draws a cream
     * core on the lighting sun. Scene geometry drawn afterward still occludes it.
     * @param {import('three').Camera} camera
     * @param {import('three').Vector3} solar
     * @param {number} night
     * @param {number} cloud
     */
    aimSun(camera, solar, night, cloud) {
      aspect.value = camera.aspect || 1
      if (night > 0.5 || cloud > 0.72 || !solar) {
        sunUV.value.set(0.5, 0.2, 0)
        return sunUV.value
      }
      camera.updateMatrixWorld()
      _sun.copy(camera.position).addScaledVector(solar, 3000).project(camera)
      const sx = _sun.x * 0.5 + 0.5
      const sy = 0.5 - _sun.y * 0.5
      camera.getWorldDirection(_fwd)
      const facing = solar.dot(_fwd) > 0.02
      const onFilm = sx > 0.02 && sx < 0.98 && sy > 0.02 && sy < 0.98 && _sun.z > -1 && _sun.z < 1
      sunUV.value.set(sx, sy, facing && onFilm ? 1 : 0)
      return sunUV.value
    },
    get sun() {
      return sunUV.value
    },
    get sunAspect() {
      return aspect.value
    },
    dispose() {
      target.dispose()
      quad.dispose()
    },
  }
}

/**
 * Crop-guard blit of opaque colour, replacing background (viewZ≈0) with sky.
 */
export function makeAtmosphereCompositeBlit() {
  const sceneMap = texture(new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1))
  const atmosMap = texture(new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1))
  const depthMap = texture(new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType))
  const guard = uniform(0)
  const sunUV = uniform(new T.Vector3(0.5, 0.2, 0))
  const aspect = uniform(1)
  const quad = makeShaderQuad({
    fragmentNode: Fn(() => {
      const g = guard
      const st = uv().mul(float(1).sub(g.mul(2))).add(g)
      const viewZ = depthMap.sample(st).x
      const scene = sceneMap.sample(st).rgb
      const raw = atmosMap.sample(uv()).rgb
      const atmos = min(raw, 0.84)
        .add(float(0.16).mul(float(1).sub(exp(max(vec3(0), raw.sub(0.84)).mul(-6.25)))))
        .toVar()
      const dSun = length(uv().sub(sunUV.xy).mul(vec2(aspect, 1)))
      const skyPx = viewZ.lessThan(0.001)
      const core = float(1).sub(smoothstep(float(0.01), float(0.017), dSun))
      const halo = exp(dSun.mul(-48)).mul(float(1).sub(core))
      atmos.assign(mix(atmos, vec3(1.0, 0.94, 0.78), core.mul(sunUV.z).mul(skyPx)))
      atmos.addAssign(vec3(0.22, 0.14, 0.05).mul(halo).mul(sunUV.z).mul(skyPx))
      return vec4(select(viewZ.lessThan(0.001), atmos, scene), 1)
    })(),
  })
  return {
    /**
     * @param {import('three').WebGPURenderer} renderer
     * @param {{ colour: import('three').Texture, atmosphere: import('three').Texture, depth: import('three').Texture, guard?: number }} maps
     */
    render(renderer, maps) {
      sceneMap.value = maps.colour
      atmosMap.value = maps.atmosphere
      depthMap.value = maps.depth
      guard.value = maps.guard ?? 0
      if (maps.sunUV) sunUV.value.copy(maps.sunUV)
      if (maps.aspect) aspect.value = maps.aspect
      const prev = renderer.autoClear
      renderer.autoClear = true
      quad.render(renderer)
      renderer.autoClear = prev
    },
    dispose() {
      quad.dispose()
    },
  }
}
