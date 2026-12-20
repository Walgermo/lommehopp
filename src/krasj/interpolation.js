// In slow motion a physics tick can span several frames. Keep the lens,
// skier and debris on one fractional clock, one tick behind the simulation.
// Reuse the presentation objects so instanced props keep their run cache.
export function interpolator(size, extra) {
  const pose = ['x', 's', 'y', 'pitch', 'yaw', 'roll', 'spin', 'lean', 'shock', 'v', 'vx', extra]
  const previous = {},
    image = {},
    shot = {}
  const broken = new Uint8Array(size)
  return {
    before(run, edit) {
      Object.assign(previous, run)
      broken.set(run.broken)
      previous.broken = broken
      if (edit) Object.assign(shot, edit)
    },
    sample(run, fraction) {
      Object.assign(image, previous)
      for (const key of pose) image[key] += (run[key] - previous[key]) * fraction
      image.tick += fraction
      return image
    },
    shot,
  }
}
