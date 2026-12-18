import { Vector3 } from 'three/webgpu'
import data from '../../rig-data.json' with { type: 'json' }
import { physicsRig } from '../rig.js'
import { collision, fallPose, simulateFall } from '../fall.js'
import { impactBed } from '../impact.js'
import { jointNames } from './joints.js'

const { max, min, hypot, round } = Math

// The rig is only scratch space. fallPose copies all positions before
// simulateFall constructs the per-rider constraint system.
let rig
export function beginTumble(r, terrain, time, hit) {
  rig ??= physicsRig(data.hopper)
  rig.root.scale.setScalar(1.09)
  rig.root.position.set(r.x, r.y + 0.03 - 0.64 * r.sink, -r.s)
  const snowRoll = r.snowRoll || 0
  rig.root.rotation.set(r.tilt, -r.yaw, r.roll + snowRoll * 0.31, 'YXZ')
  rig.pose(r.lean - snowRoll * 1.75, min(1, r.air * 1.6), time, r.shock)
  const rest = fallPose(rig)
  const bed = r.s < terrain.length ? impactBed(terrain, null, false) : null
  bed?.reset(r.x, -r.s)
  let contact
  if (hit?.pulse) {
    // The moving fruit has already exchanged linear momentum with the ski.
    // Apply only its off-centre torque to the released joints.
    contact = {
      speed: hypot(r.vx, r.vy, r.v),
      normal: new Vector3(hit.nx, hit.ny, -hit.ns),
      point: new Vector3(hit.x, hit.y, -hit.s),
      impact: 0,
      spinImpulse: hit.pulse,
      separate: true,
    }
  } else if (r.swept || hit) {
    contact = collision({ ...r, status: 'crash', contact: hit }, terrain)
  } else {
    // A player-to-player collision has already exchanged the lateral impulse.
    const speed = hypot(r.vx, r.vy, r.v)
    contact = { speed, normal: new Vector3(0, 1, 0), impact: min(r.impact, speed), separate: true }
  }
  return { bed, physics: simulateFall(rest, contact, r, terrain, bed) }
}

export function stepTumble(r, { physics, bed }, terrain) {
  // Two 120 Hz steps per network simulation tick. Keep the deformed bed
  // in the contact loop and send only actual joint contacts to the clients.
  let touch = 0,
    shock = 0
  const { by } = physics
  for (let i = 0; i < 2 && !physics.settled; i++) {
    physics.step()
    shock = max(shock, physics.knock)
    bed?.step(by)
    for (let j = 0; j < jointNames.length; j++) if (by[jointNames[j]].contact) touch |= 1 << j
  }
  const { pos, v } = by.belly
  // The ice slide retains its forward momentum and swept water timer.
  // Let the body roll in that moving frame rather than braking the race
  // anchor to a standstill when the joints settle on flat ice.
  const sliding = r.s >= terrain.length
  if (!sliding) {
    r.x = pos.x
    r.y = pos.y
    r.s = -pos.z
    r.vx = v.x
    r.vy = v.y
    r.v = -v.z
    r.air = touch ? 0 : max(0, pos.y - terrain.height(r.x, r.s) - by.belly.radius)
  }
  r.touch = touch
  r.shock = max(r.shock * 0.75, min(1, shock / 6))
  r.spin = physics.score().degrees
  const originY = sliding ? max(terrain.height(r.x, r.s), pos.y - 0.23) : pos.y
  r.joints = []
  for (const key of jointNames) {
    const { pos: p } = by[key]
    r.joints.push(round((p.x - pos.x) * 100), round((p.y - originY) * 100), round((p.z - pos.z) * 100))
  }
}
