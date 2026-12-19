import { Color } from 'three/webgpu'

// The packed distance pass must cover the same pixels as the opaque scene.
// r187 copies positionNode, alphaTest and alphaMap to scene.overrideMaterial,
// but a raw fragmentNode bypasses the alpha test and the source mask.
export function makeViewZPass(depthMaterial) {
  const cutouts = new Map()
  const solids = new Map([[depthMaterial.side, depthMaterial]])

  function release() {
    this.removeEventListener('dispose', release)
    cutouts.get(this).dispose()
    cutouts.delete(this)
  }

  function forSource(material) {
    if (!material.maskNode && !(material.alphaTest > 0)) {
      // Match the colour pass. Summit ridges need both faces, while the
      // underside of a front-facing surface must never close a sky gap.
      if (!solids.has(material.side)) {
        const solid = depthMaterial.clone()
        solid.side = material.side
        solids.set(material.side, solid)
      }
      return solids.get(material.side)
    }
    let cutout = cutouts.get(material)
    if (!cutout) {
      cutout = depthMaterial.clone()
      // Keep the usual NodeMaterial discard logic and only replace its output.
      cutout.outputNode = depthMaterial.fragmentNode
      cutout.fragmentNode = null
      cutout.color = new Color()
      cutouts.set(material, cutout)
      material.addEventListener('dispose', release)
    }
    cutout.side = material.side
    cutout.map = material.alphaTest > 0 ? material.map : null
    cutout.maskNode = material.maskNode ?? null
    cutout.opacity = material.opacity
    cutout.opacityNode = material.opacityNode ?? null
    return cutout
  }

  function draw(object, scene, camera, geometry, material, group, lights, clipping, passId) {
    if (
      !material.depthWrite ||
      !material.allowOverride ||
      geometry.attributes.particleCenter ||
      object.isPoints
    )
      return
    scene.overrideMaterial = forSource(material)
    this.renderObject(object, scene, camera, geometry, material, group, lights, clipping, passId)
  }

  return {
    render(renderer, scene, camera) {
      const previous = scene.overrideMaterial
      const background = scene.background
      const previousDraw = renderer.getRenderObjectFunction?.()
      try {
        // Keep the zero clear value for every sky pixel.
        scene.background = null
        scene.overrideMaterial = depthMaterial
        renderer.setRenderObjectFunction?.(draw)
        renderer.render(scene, camera)
      } finally {
        renderer.setRenderObjectFunction?.(previousDraw)
        scene.overrideMaterial = previous
        scene.background = background
      }
    },
    dispose() {
      for (const material of cutouts.keys()) release.call(material)
      for (const solid of solids.values()) solid.dispose()
      solids.clear()
    },
  }
}
