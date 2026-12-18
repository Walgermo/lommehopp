/**
 * Sky dome is depthless-capture only (composited where viewZ≈0).
 * Coast/summit/fjord stay in the main depth-bearing scene; Metal depthStencil
 * format is guaranteed by patchMetalDepthStencilFormat (LOM-29).
 */
import * as T from 'three/webgpu'
import { Fn, float, select, texture, uniform, uv, vec4 } from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'

export function isSkyDomeAtmosphereMaterial(material) {
  return material?.name === 'skyDomeAtmosphere'
}

function isSkyDomeMesh(object) {
  return object?.isMesh && isSkyDomeAtmosphereMaterial(object.material)
}

/** @param {import('three').Object3D} scene */
export function forEachSkyDomeMesh(scene, fn) {
  if (!scene?.traverse) return
  scene.traverse((object) => {
    if (isSkyDomeMesh(object)) fn(object)
  })
}

/** Force skyDomeAtmosphere meshes off the render list. */
export function hideSkyDomeAtmosphere(scene) {
  forEachSkyDomeMesh(scene, (object) => {
    object.visible = false
  })
}

/** @deprecated alias — only the sky dome is depthless-captured now */
export function hideAtmosphere(scene) {
  hideSkyDomeAtmosphere(scene)
}

/**
 * Depthless sky-only capture: reveal skyDome, hide everything else.
 * Always leaves the sky hidden afterward.
 * @param {import('three').Object3D} scene
 */
export function beginDepthlessSkyCapture(scene) {
  const hiddenOthers = []
  const skyMeshes = []
  if (!scene?.traverse) return { hiddenOthers, skyMeshes }
  scene.traverse((object) => {
    if (!object?.isMesh) return
    if (isSkyDomeMesh(object)) {
      skyMeshes.push(object)
      object.visible = true
      return
    }
    if (object.visible) {
      object.visible = false
      hiddenOthers.push(object)
    }
  })
  return { hiddenOthers, skyMeshes }
}

/** @deprecated use beginDepthlessSkyCapture */
export function beginDepthlessAtmosphereCapture(scene) {
  return beginDepthlessSkyCapture(scene)
}

/** @param {{ hiddenOthers: import('three').Object3D[], skyMeshes?: import('three').Object3D[], atmosphereMeshes?: import('three').Object3D[] }} token */
export function endDepthlessSkyCapture(token) {
  if (!token) return
  for (const object of token.hiddenOthers) object.visible = true
  token.hiddenOthers.length = 0
  const meshes = token.skyMeshes || token.atmosphereMeshes || []
  for (const object of meshes) object.visible = false
  meshes.length = 0
}

/** @deprecated use endDepthlessSkyCapture */
export function endDepthlessAtmosphereCapture(token) {
  endDepthlessSkyCapture(token)
}

/** @deprecated */
export function isAtmosphereMaterial(material) {
  return isSkyDomeAtmosphereMaterial(material)
}

/** @deprecated */
export function forEachAtmosphereMesh(scene, fn) {
  forEachSkyDomeMesh(scene, fn)
}

/**
 * Depthless sky RT + fullscreen blit for pond/canvas paths without lens film.
 */
export function makeAtmospherePass() {
  const target = new T.RenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
  })
  target.texture.name = 'skyDepthless'
  const map = texture(target.texture)
  const quad = makeShaderQuad({
    fragmentNode: Fn(() => vec4(map.sample(uv()).rgb, float(1)))(),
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
      const token = beginDepthlessSkyCapture(scene)
      const prev = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        map.value = target.texture
      } finally {
        endDepthlessSkyCapture(token)
        hideSkyDomeAtmosphere(scene)
        renderer.setRenderTarget(prev)
      }
    },
    /**
     * @param {import('three').WebGPURenderer} renderer
     * @param {{ clear?: boolean }} [opts]
     */
    blit(renderer, opts = {}) {
      const clear = opts.clear !== false
      const prev = renderer.autoClear
      renderer.autoClear = clear
      map.value = target.texture
      quad.render(renderer)
      renderer.autoClear = prev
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
  const quad = makeShaderQuad({
    fragmentNode: Fn(() => {
      const g = guard
      const st = uv().mul(float(1).sub(g.mul(2))).add(g)
      const viewZ = depthMap.sample(st).x
      const scene = sceneMap.sample(st).rgb
      const atmos = atmosMap.sample(uv()).rgb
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
