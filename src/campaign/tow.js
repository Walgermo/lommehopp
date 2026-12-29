// Render-only hitch. Follow the actual lateral displacement of the skier,
// keeping the tow length fixed. A standing reversal needs a pivot as well
// or the sled would travel backwards right through the skier.
const { sin, cos, atan2, PI, min, max } = Math
const heading = [PI / 2, -PI / 2, 0, PI]
const length = 3.25
function turn(from, to, limit) {
  const d = atan2(sin(to - from), cos(to - from))
  return from + max(-limit, min(limit, d))
}

export function towPose() {
  let last, headingNow, angle, rearX, rearZ
  return (r) => {
    const target = heading[r.dir]
    const dt = (r.tick - last) / 120
    // Pivot around the pair on a narrow bridge, inside the railings.
    const gap = Math.abs(r.z - 60)
    const bridge = r.section === 1 ? max(0, min(1, (12 - gap) / 2.4)) : 0
    if (last == null || r.tick < last || dt > 0.5) {
      headingNow = angle = target
    } else if (dt > 0) {
      headingNow = turn(headingNow, target, 6.5 * dt)
      const drawn = atan2(rearX - r.x, rearZ - r.z)
      // Limit the angle at the harness as the runners cut the corner.
      const joint = turn(headingNow, drawn, 0.69 * (1 - bridge))
      angle = turn(angle, joint, 6.5 * dt)
    }
    last = r.tick
    const dx = length * sin(angle)
    const x = r.x - bridge * dx * 0.62
    rearX = x + dx
    rearZ = r.z + length * cos(angle)
    return { x, yaw: headingNow, rearX, rearZ, angle }
  }
}
