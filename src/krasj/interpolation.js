import { renderPose } from '../core/fixed-step.js'

// In slow motion a physics tick can span several frames. Keep the lens,
// skier and debris on one fractional clock, one tick behind the simulation.
// Reuse the presentation objects so instanced props keep their run cache.
export function interpolator(size, extra) {
  const pose = renderPose(
    ['x', 's', 'y', 'pitch', 'yaw', 'roll', 'spin', 'lean', 'shock', 'v', 'vx', extra],
    {
      base: 'previous',
      continuous: () => true,
    },
  )
  const shot = {}
  const broken = new Uint8Array(size)
  return {
    before(run, edit) {
      pose.before(run)
      broken.set(run.broken)
      pose.previous.broken = broken
      if (edit) Object.assign(shot, edit)
    },
    sample: pose.sample,
    shot,
  }
}
