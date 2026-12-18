/**
 * Lightweight sim-vs-picture timing for benches / M5 load runs.
 * Inspired by Swash’s profiler split — no GPU timestamps, just CPU wall clocks
 * around the known work buckets.
 */
export const passTiming = {
  simMs: 0,
  mirrorMs: 0,
  opaqueMs: 0,
  pictureMs: 0,
  frames: 0,
}

export function resetPassTiming() {
  passTiming.simMs = 0
  passTiming.mirrorMs = 0
  passTiming.opaqueMs = 0
  passTiming.pictureMs = 0
  passTiming.frames = 0
}

/** @param {'sim'|'mirror'|'opaque'|'picture'} bucket */
export function timePass(bucket, fn) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  try {
    return fn()
  } finally {
    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    if (bucket === 'sim') passTiming.simMs += dt
    else if (bucket === 'mirror') passTiming.mirrorMs += dt
    else if (bucket === 'opaque') passTiming.opaqueMs += dt
    else if (bucket === 'picture') passTiming.pictureMs += dt
    else {
      const _exhaustive = bucket
      void _exhaustive
    }
  }
}

export function endPassFrame() {
  passTiming.frames++
}

if (typeof window !== 'undefined') {
  window.__LOMMEHOPP_PASS__ = {
    stats: passTiming,
    reset: resetPassTiming,
  }
}
