/**
 * *Atmosphere NodeMaterials (skyDome / coast / summit / fjord) must only ever
 * draw into a depthless RT. Metal LOM-29 leaves depthStencil.format undefined
 * when they bind canvas or depth-bearing RTs (*Atmosphere_N).
 */
import * as T from 'three/webgpu'
import { Fn, float, select, texture, uniform, uv, vec4 } from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'

export function isAtmosphereMaterial(material) {
  return typeof material?.name === 'string' && /Atmosphere$/.test(material.name)
}

function isAtmosphereMesh(object) {
  return object?.isMesh && isAtmosphereMaterial(object.material)
}

/** @param {import('three').Object3D} scene */
export function forEachAtmosphereMesh(scene, fn) {
  if (!scene?.traverse) return
  scene.traverse((object) => {
    if (isAtmosphereMesh(object)) fn(object)
  })
}

/** Force every *Atmosphere mesh off the render list. */
export function hideAtmosphere(scene) {
  forEachAtmosphereMesh(scene, (object) => {
    object.visible = false
  })
}

/** @deprecated use hideAtmosphere */
export function hideSkyDomeAtmosphere(scene) {
  hideAtmosphere(scene)
}

/**
 * Depthless atmosphere-only capture: reveal *Atmosphere meshes, hide everything else.
 * Always leaves atmosphere hidden after endDepthlessAtmosphereCapture.
 * @param {import('three').Object3D} scene
 */
export function beginDepthlessAtmosphereCapture(scene) {
  const hiddenOthers = []
  const atmosphereMeshes = []
  if (!scene?.traverse) return { hiddenOthers, atmosphereMeshes }
  scene.traverse((object) => {
    if (!object?.isMesh) return
    if (isAtmosphereMesh(object)) {
      atmosphereMeshes.push(object)
      object.visible = true
      return
    }
    if (object.visible) {
      object.visible = false
      hiddenOthers.push(object)
    }
  })
  return { hiddenOthers, atmosphereMeshes }
}

/** @deprecated use beginDepthlessAtmosphereCapture */
export function beginDepthlessSkyCapture(scene) {
  return beginDepthlessAtmosphereCapture(scene)
}

/** @param {{ hiddenOthers: import('three').Object3D[], atmosphereMeshes?: import('three').Object3D[], skyMeshes?: import('three').Object3D[] }} token */
export function endDepthlessAtmosphereCapture(token) {
  if (!token) return
  for (const object of token.hiddenOthers) object.visible = true
  token.hiddenOthers.length = 0
  const meshes = token.atmosphereMeshes || token.skyMeshes || []
  for (const object of meshes) object.visible = false
  meshes.length = 0
}

/** @deprecated use endDepthlessAtmosphereCapture */
export function endDepthlessSkyCapture(token) {
  endDepthlessAtmosphereCapture(token)
}

/**
 * Depthless colour RT + fullscreen blit for pond/canvas paths without lens film.
 */
export function makeAtmospherePass() {
  const target = new T.RenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
  })
  target.texture.name = 'atmosphereDepthless'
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
     * Capture every *Atmosphere mesh into the depthless RT; leave them hidden.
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
      const token = beginDepthlessAtmosphereCapture(scene)
      const prev = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        map.value = target.texture
      } finally {
        endDepthlessAtmosphereCapture(token)
        hideAtmosphere(scene)
        renderer.setRenderTarget(prev)
      }
    },
    /**
     * Fullscreen blit to the current render target (usually canvas).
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
 * Crop-guard blit of opaque colour, replacing background (viewZ≈0) with atmosphere.
 * Needed because opaque RTs clear sky texels to black and would wipe a prior blit.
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
