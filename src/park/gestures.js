import * as T from 'three/webgpu'
import { landingLoad } from './snow.js'

const { sin } = Math
const { smoothstep: ease } = T.MathUtils
const mittenOffset = 0.09

// Swing both halves of each arm about the same shoulder anchor in the
// skier's local frame. The rig restores its bind pose at the next tick.
export function gestures({ parts, joints }) {
  const swing = new T.Quaternion(),
    rotation = new T.Euler(),
    anchor = new T.Vector3(),
    handAxis = new T.Vector3(),
    kneeAxis = new T.Vector3(),
    hipAxis = new T.Vector3(),
    shoulder = new T.Vector3(),
    identity = new T.Quaternion()
  function rotatePart(part) {
    part.position.sub(anchor).applyQuaternion(swing).add(anchor)
    part.quaternion.premultiply(swing)
  }
  return (air, tuck, fall, time, r, still) => {
    // The hands trail the pop, then follow the knees into compression.
    // Use the simulated touchdown time so a backwards seek repeats it.
    const landing = r.landings.at(-1)
    const age = time - (landing?.time ?? 0)
    const rebound =
      !air && landing && age < 1 ? landingLoad(landing) * sin(age * 18) * Math.exp(-6.4 * age) * 0.66 : 0
    // Fold from the hips, then aim each mitten at its own knee. Transform
    // the existing rigid pieces together so their elbow seams stay closed.
    const grab = air * ease(r.grab, 0, 1)
    if (grab) {
      const { torso, shinL, forearmL } = parts
      anchor.copy(joints.hipL.position).applyQuaternion(torso.quaternion).add(torso.position)
      hipAxis.set(1, 0, 0).applyQuaternion(torso.quaternion)

      // Work in the torso's sagittal plane. A rigid arm reaches the
      // outside of the knee when its shoulder is one arm length away.
      // The moulds have different starting hip angles and elbow bends.
      const inverse = swing.copy(torso.quaternion).invert()
      shoulder.copy(joints.shoulderL.position).sub(joints.hipL.position)
      kneeAxis
        .copy(joints.kneeL.position)
        .applyQuaternion(shinL.quaternion)
        .add(shinL.position)
        .sub(anchor)
        .applyQuaternion(inverse)
      kneeAxis.x -= mittenOffset
      handAxis
        .copy(joints.wristL.position)
        .applyQuaternion(forearmL.quaternion)
        .add(forearmL.position)
        .sub(anchor)
        .applyQuaternion(inverse)
        .sub(shoulder)
      // Project the arm reach into that same plane, then solve the
      // hip–shoulder–mitten triangle. Both sides share one hip hinge.
      const reachSq = handAxis.lengthSq() - (shoulder.x - kneeAxis.x) ** 2
      shoulder.x = kneeAxis.x = 0
      const cosine =
        (shoulder.lengthSq() + kneeAxis.lengthSq() - reachSq) / (2 * shoulder.length() * kneeAxis.length())
      const goal = Math.acos(T.MathUtils.clamp(cosine, -1, 1))
      swing.setFromAxisAngle(hipAxis, (goal - shoulder.angleTo(kneeAxis)) * grab)
      rotatePart(parts.torso)
      rotatePart(parts.head)
      for (const side of ['L', 'R']) {
        rotatePart(parts['arm' + side])
        rotatePart(parts['forearm' + side])
      }
    }
    const flick = r.pop && r.flight < 0.38 ? 0.32 * sin((Math.PI * r.flight) / 0.38) : 0
    for (const side of ['L', 'R']) {
      const dir = side === 'L' ? -1 : 1
      const reach = air * (0.96 - 0.68 * tuck) + fall * 1.25
      const sweep = reach * (0.59 + dir * 0.61 + 0.31 * sin(time * 5 + dir))
      anchor
        .copy(joints['shoulder' + side].position)
        .applyQuaternion(parts.torso.quaternion)
        .add(parts.torso.position)
      swing.setFromEuler(rotation.set(sweep, 0, dir * reach))
      const upper = parts['arm' + side]
      const hand = parts['forearm' + side]
      rotatePart(upper)
      rotatePart(hand)
      if (grab) {
        const shin = parts['shin' + side]
        handAxis
          .copy(joints['wrist' + side].position)
          .applyQuaternion(hand.quaternion)
          .add(hand.position)
          .sub(anchor)
        kneeAxis
          .copy(joints['knee' + side].position)
          .applyQuaternion(shin.quaternion)
          .add(shin.position)
          .sub(anchor)
        kneeAxis.addScaledVector(hipAxis, dir * mittenOffset)
        swing.setFromUnitVectors(handAxis.normalize(), kneeAxis.normalize()).slerp(identity, 1 - grab)
        rotatePart(upper)
        rotatePart(hand)
      }
      if (still) continue
      const curl = (1 - grab) * (rebound + flick + air * (0.38 * tuck + dir * 0.19 * r.spinRate))
      if (!curl) continue
      anchor
        .copy(joints['elbow' + side].position)
        .applyQuaternion(upper.quaternion)
        .add(upper.position)
      swing.setFromEuler(rotation.set(curl, 0, 0))
      rotatePart(hand)
    }
  }
}
