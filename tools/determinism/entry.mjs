// Bundle entry for running the golden replays in other engines. det-math must
// be installed before the simulation modules evaluate, so they are loaded lazily.
import { installDetMath } from '../../src/core/det-math.js'

export async function run(suites, { detMath = false, detPow = false } = {}) {
  if (detMath || detPow) installDetMath(Math, { withPow: detPow })
  const { compare } = await import('./compare.mjs')
  return compare(suites)
}
