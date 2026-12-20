import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { classicMould } from './jumper.js'
import { distant } from './gpu/rider-geometry.js'
import { ghostTape } from './jump-cup.js'
import { venue } from './jump-hills.js'

// One translucent draw. Offset to the far side of the landing so the
// real ski stays clear. Synchronise at the lip, independent of start gate.
export function jumpGhost(scene) {
  if (!venue.practice) return null
  const model = classicMould()
  model.updateMatrixWorld(true)
  const parts = []
  model.traverse((mesh) => {
    if (!mesh.isMesh || ['Tread', 'Ivory'].includes(mesh.material.name)) return
    const geo = new T.BufferGeometry()
    geo.setIndex(mesh.geometry.index)
    geo.setAttribute('position', mesh.geometry.attributes.position.clone())
    geo.applyMatrix4(mesh.matrixWorld)
    parts.push(geo)
  })
  const material = new T.MeshBasicMaterial({ color: 0x0867bb, transparent: true, depthWrite: false })
  const ghost = new T.Mesh(distant(mergeGeometries(parts)), material)
  ghost.visible = false
  scene.add(ghost)
  return (r, mode, replay) => {
    const frames = ghostTape.current?.frames
    const frame = frames?.[r.airSteps]
    ghost.visible = !!frame && r.took && r.status === 'running' && mode === 'run' && !replay
    if (!ghost.visible) return
    material.opacity = 0.42 * Math.min(1, r.airSteps / 20, (frames.length - r.airSteps) / 20)
    ghost.position.set(-1.42, frame.y, -frame.s)
    ghost.rotation.x = frame.pitch
  }
}
