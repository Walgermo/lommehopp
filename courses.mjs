import * as park from './src/park/physics.js'
import * as pond from './src/pond/physics.js'

// Fixed-start courses use a held button mask, one simulation tick at a time.
// The server derives every public score field from the completed replay.
export const courses = new Map([
  [
    'park',
    {
      title: 'Triksparken',
      physics: park,
      maxTicks: 60 * park.HZ,
      maxMask: 31,
      details: ({ score, results }) => ({ total: score, results }),
    },
  ],
  [
    'pond',
    {
      title: 'Vannsklie',
      physics: pond,
      maxTicks: pond.MAX_TICKS,
      maxMask: 15,
      details: ({ score, results, hits, distance, perfect, success }) => ({
        total: score,
        results,
        hits,
        distance,
        perfect,
        success,
      }),
    },
  ],
])
