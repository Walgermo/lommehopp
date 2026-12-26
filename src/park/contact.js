import { MathUtils } from 'three/webgpu'
import { skiLift } from '../ski-motion.js'
import { height, slope } from './physics.js'

// Landings are on the planar runouts, with world z = -s. Project each
// mesh onto the unnormalised plane normal (0, 1, grade) in local space.
// Its y component is one, so the result is a vertical gap in course metres.
export function landingGap(pivot, ski, s, flex) {
  const grade = slope(s)
  const intercept = height(s) - grade * s
  let gap = Infinity
  pivot.updateMatrixWorld(true)
  pivot.traverseVisible((mesh) => {
    if (!mesh.isMesh || mesh.name === 'scarf') return
    const p = mesh.geometry.attributes.position
    const m = mesh.matrixWorld.elements
    const x = m[1] + grade * m[2]
    const y = m[5] + grade * m[6]
    const z = m[9] + grade * m[10]
    const offset = m[13] + grade * m[14] - intercept
    const deck = mesh.parent === ski
    // Reuse the renderer's rigid bounds to reject high body parts.
    // The shader bends the ski outside its undeformed bounds.
    const sphere = mesh.geometry.boundingSphere
    if (!deck && sphere) {
      const c = sphere.center
      const bottom = offset + x * c.x + y * c.y + z * c.z - sphere.radius * Math.sqrt(x * x + y * y + z * z)
      if (bottom >= gap) return
    }
    for (let i = 0; i < p.count; i++) {
      const span = p.getZ(i)
      const lift = deck ? flex * skiLift(span) : 0
      gap = Math.min(gap, offset + x * p.getX(i) + y * (p.getY(i) + lift) + z * span)
    }
  })
  return Number.isFinite(gap) ? gap : 0
}

// Hand the airborne hip pivot over to the actual lowest point gradually.
// A rotating tip can already reach the snow before the boots would land.
export function landingShift(gap, air, remaining) {
  const blend = air ? 1 - MathUtils.smoothstep(air, 0, 1.6) : MathUtils.smoothstep(remaining, 0, 0.08)
  return Math.max(-gap, Math.min(0, air - gap) * blend)
}
