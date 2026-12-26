import * as T from 'three/webgpu'

export function makeRig(template) {
  const root = template.clone()
  const parts = Object.fromEntries(root.children.map((o) => [o.name, o]))
  const { torso, head } = parts
  const joints = {}
  function joint(name, part, x, y, z) {
    const node = new T.Object3D()
    node.name = name + 'Anchor'
    node.position.set(x, y, z)
    part.add(node)
    joints[name] = node
  }
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1
    const shin = parts['shin' + side]
    const boot = parts['boot' + side]
    // The boot stays level in play and travels with the shin in a fall.
    shin.add(boot)
    delete parts['boot' + side]
    joint('ankle' + side, boot, s * 0.085, 0.162, 0)
    joint('knee' + side, shin, s * 0.085, 0.362, -0.035)
    joint('hip' + side, torso, s * 0.082, 0.693, 0.011)
    joint('shoulder' + side, torso, s * 0.206, 1.146, 0.002)
    joint('elbow' + side, parts['arm' + side], s * 0.211, 0.904, 0.031)
    joint('wrist' + side, parts['forearm' + side], s * 0.185, 0.666, 0.058)
  }
  joint('head', head, 0, 0, 0)
  joint('neck', torso, 0, 1.3, -0.022)
  const pivot = new T.Vector3(0, 0.162, 0)
  // Hoppbakke only. Fit the ankle-to-head chord of each mould to a
  // 28° flight attitude, allowing for the ordinary airborne lean.
  const upright = Math.atan2(head.position.y - pivot.y, -head.position.z)
  const airLean = 0.107
  const glideLean = Math.max(0, upright - airLean - T.MathUtils.degToRad(28))
  const rotation = new T.Euler(0, 0, 0, 'ZXY')
  const delta = new T.Quaternion()
  const swivel = new T.Quaternion()
  const flexible = Object.values(parts)
    .filter((p) => p !== parts.ski)
    .map((body) => ({
      body,
      offset: body.position.clone().sub(pivot),
      q: body.quaternion.clone().normalize(),
    }))
  const boots = [root.getObjectByName('bootL'), root.getObjectByName('bootR')]
  // Work in the tilted rig frame. Carry each joint displacement down the
  // chain so the moulds stay connected even in the pre-tucked Alpine pose.
  const axis = new T.Vector3()
  const anchor = new T.Vector3()
  const hip = new T.Vector3()
  const kneeShift = new T.Vector3()
  const hipShift = new T.Vector3()
  const bend = new T.Quaternion()
  const range = parts.thighL.quaternion.x > 0.4 ? 0.2 : 1
  function swing(part) {
    part.position.sub(anchor).applyQuaternion(bend).add(anchor)
    part.quaternion.premultiply(bend)
  }
  function absorb(stroke, reach) {
    axis.set(1, 0, 0).applyQuaternion(delta)
    const shin = parts.shinL
    kneeShift.copy(joints.kneeL.position).applyQuaternion(shin.quaternion).add(shin.position)
    anchor.copy(pivot)
    bend.setFromAxisAngle(axis, -0.39 * stroke * range)
    swing(shin)
    swing(parts.shinR)
    anchor.copy(kneeShift)
    kneeShift.copy(joints.kneeL.position).applyQuaternion(shin.quaternion).add(shin.position).sub(anchor)

    bend.setFromAxisAngle(axis, 0.52 * stroke * range)
    hip.copy(joints.hipL.position).applyQuaternion(torso.quaternion).add(torso.position)
    hipShift.copy(hip).sub(anchor).applyQuaternion(bend).add(anchor).add(kneeShift).sub(hip)
    swing(parts.thighL)
    swing(parts.thighR)
    parts.thighL.position.add(kneeShift)
    parts.thighR.position.add(kneeShift)
    torso.position.add(hipShift)
    head.position.add(hipShift)
    bend.setFromAxisAngle(axis, 0.31 * reach * range)
    for (const side of ['L', 'R']) {
      anchor.copy(joints['shoulder' + side].position).applyQuaternion(torso.quaternion).add(torso.position)
      const arm = parts['arm' + side]
      const forearm = parts['forearm' + side]
      arm.position.add(hipShift)
      forearm.position.add(hipShift)
      swing(arm)
      swing(forearm)
    }
  }

  function spotLanding({ gaze, shoulders, turn, spread, correct }, glide) {
    // Open the chest about the hip line. Carry the entire upper chain
    // together, including both shoulder anchors used by the park gestures.
    const open = 0.24 * shoulders
    if (open) {
      axis.set(1, 0, 0).applyQuaternion(delta)
      anchor.copy(joints.hipL.position).applyQuaternion(torso.quaternion).add(torso.position)
      bend.setFromAxisAngle(axis, open)
      swing(torso)
      swing(head)
      swing(parts.armL)
      swing(parts.armR)
      swing(parts.forearmL)
      swing(parts.forearmR)
    }
    // Rotate each moulded arm in the chest frame. Both pieces pivot at
    // the same shoulder so their elbow seam stays closed throughout.
    if (spread || correct) {
      for (const side of ['L', 'R']) {
        const sign = side === 'L' ? -1 : 1
        anchor.copy(joints['shoulder' + side].position).applyQuaternion(torso.quaternion).add(torso.position)
        axis.set(0, 0, 1).applyQuaternion(torso.quaternion)
        bend.setFromAxisAngle(axis, sign * spread)
        swing(parts['arm' + side])
        swing(parts['forearm' + side])
        if (correct) {
          axis.set(1, 0, 0).applyQuaternion(torso.quaternion)
          bend.setFromAxisAngle(axis, (0.63 + sign * 0.25) * correct)
          swing(parts['arm' + side])
          swing(parts['forearm' + side])
        }
      }
    }
    // Spot the runout before opening, keeping the gaze steady as the
    // chest comes up. Turn around the collar when landing switch.
    if (gaze || turn || glide) {
      anchor.copy(joints.neck.position).applyQuaternion(torso.quaternion).add(torso.position)
      bend.setFromEuler(rotation.set(0.75 * glide - 0.21 * gaze - open * 0.8, turn, 0, 'YXZ'))
      swing(head)
    }
  }

  function pose(lean, air, time, impact, stroke = 0, reach = stroke, landing = null) {
    air = T.MathUtils.clamp(air, 0, 1)
    impact = T.MathUtils.clamp(impact, 0, 1)
    // Decomposing the ragdoll matrices can introduce minute scale drift.
    // Reset the exact contact frame so repeated falls start identically.
    parts.ski.position.set(0, 0, 0)
    parts.ski.quaternion.identity()
    parts.ski.scale.setScalar(1)
    const glide = (landing?.glide ?? 0) * glideLean
    delta.setFromEuler(rotation.set(-air * airLean - impact * 0.125 - glide, 0, -lean * 0.38, 'ZXY'))
    for (const { body, offset, q } of flexible) {
      body.scale.setScalar(1)
      body.position.copy(offset).applyQuaternion(delta).add(pivot)
      body.quaternion.multiplyQuaternions(delta, q)
    }
    // The server and ragdoll handoff use the unchanged four-argument pose.
    if (stroke || reach) absorb(stroke, reach)
    if (landing) spotLanding(landing, glide)
    for (const boot of boots) {
      boot.quaternion.copy(boot.parent.quaternion).invert()
      boot.position.copy(boot.parent.position).negate().applyQuaternion(boot.quaternion)
    }
    swivel.setFromEuler(
      rotation.set(
        air * 0.085 + 0.018 * Math.sin(time * 3) - impact * 0.14,
        -lean * 0.28,
        lean * 0.13,
        'XYZ',
      ),
    )
    head.quaternion.multiply(swivel)
  }
  return { root, pose, parts, joints }
}

// Server and local practice only need the joint transforms, not the meshes.
export function physicsRig(description) {
  const group = new T.Group()
  for (const [name, translation, rotation] of description) {
    const part = new T.Object3D()
    part.name = name
    if (translation) part.position.fromArray(translation)
    if (rotation) part.quaternion.fromArray(rotation)
    group.add(part)
  }
  return makeRig(group)
}
