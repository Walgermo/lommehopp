import * as park from './src/park/physics.js'
import * as pond from './src/pond/physics.js'
import * as krasj from './src/krasj/physics.js'
import * as original from './src/krasj/legacy/physics.js'

// A course identifier is also the ticket scope and the leaderboard key.
// Queued submissions for the original village must still replay on that hill.
function village(physics, version) {
  return {
    title: 'Krasj',
    version,
    physics,
    maxTicks: physics.MAX_TICKS,
    maxMask: 31,
    details: ({ score, hits, bestCombo, secondary }) => ({ total: score, hits, bestCombo, secondary }),
  }
}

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
  ['krasj2', village(krasj, 2)],
  ['krasj', village(original, 1)],
])
