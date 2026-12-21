/**
 * Keep three's hemisphere light out of the specular term in scenes without an
 * environment map.
 *
 * Up to r187 a HemisphereLight lit only the diffuse term. three r188 also
 * reflects it (GGX-prefiltered sky/ground, #35612) and reflects ambient light
 * on physical materials (#35580). Our modes without `scene.environment` already
 * draw their own sky reflection (toy-reflection.js, the finish and snow
 * shaders add it through `emissiveNode`), so the new term would reflect the sky
 * twice: glossy paint, skis and the gondola wash out toward the sky colour.
 *
 * The renderer's `indirectSpecular` context (r188 `builtinIndirectSpecularContext`,
 * radiance in RGB, coverage in alpha) replaces the analytic indirect radiance
 * where coverage is 1. This node resolves per build: zero radiance with full
 * coverage when the rendered scene has no environment, and no coverage (three's
 * own result) when it has one, as in Skistua and Hytta.
 */
import * as T from 'three/webgpu'
import { context, vec4 } from 'three/tsl'

export class SkySpecularNode extends T.Node {
  static get type() {
    return 'SkySpecularNode'
  }

  constructor() {
    super('vec4')
  }

  setup(builder) {
    const scene = builder.scene
    const lit = Boolean(scene?.environment || scene?.environmentNode)
    return lit ? vec4(0, 0, 0, 0) : vec4(0, 0, 0, 1)
  }
}

/** Install on the renderer's global context; returns an uninstall function. */
export function installSkySpecular(renderer) {
  const previous = renderer.contextNode
  renderer.contextNode = context({ ...(previous?.value ?? {}), indirectSpecular: new SkySpecularNode() })
  return () => {
    renderer.contextNode = previous
  }
}
