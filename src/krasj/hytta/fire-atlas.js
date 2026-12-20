// Layout of public/hytta/fire.png, shared by the bake script and the shader.
// Frames are stored left to right, bottom to top in UV space.
export const FIRE_ATLAS = {
  width: 64,
  height: 128,
  columns: 8,
  frames: 64,
  // Simulation substeps between stored frames. Velocities are stored in
  // texels per substep, so one frame moves a sample by substeps × velocity.
  substeps: 6,
  // Playback rate of the stored frames, in frames per second of local time.
  fps: 24,
}

// One tongue per entry, in metres relative to the grate centre:
// base x, base y, depth, width, height. Bases sit at staggered depths so
// the logs hide the lower part of some tongues as the camera moves.
const TONGUES = [
  [-0.05, 0.43, -0.02, 1.15, 1.95],
  [0.42, 0.45, 0.12, 0.95, 1.6],
  [-0.48, 0.44, 0.08, 1.0, 1.65],
  [0.85, 0.4, -0.08, 0.8, 1.2],
  [-0.9, 0.41, -0.1, 0.8, 1.25],
  [0.15, 0.5, 0.3, 0.75, 1.15],
  [-0.25, 0.46, -0.24, 0.9, 1.45],
  [0.62, 0.43, -0.26, 0.7, 1.05],
  [-0.66, 0.47, 0.28, 0.7, 1.0],
  [1.08, 0.38, 0.16, 0.55, 0.8],
  [-1.1, 0.38, 0.12, 0.55, 0.82],
  [0.3, 0.42, -0.34, 0.65, 1.1],
  [-0.38, 0.52, 0.36, 0.55, 0.85],
  [0.0, 0.41, 0.2, 0.6, 0.95],
]

// ytelse keeps the six largest tongues, kvalitet ten and ultra all.
export function tongueCount(tier, mobile) {
  if (mobile || !tier) return 6
  return tier === 1 ? 10 : TONGUES.length
}

export function fireTongues(count) {
  return TONGUES.slice(0, count)
}
