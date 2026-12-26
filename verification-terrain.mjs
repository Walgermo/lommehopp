import { createMountain } from './src/freeride.js'
import { createDescent } from './src/wild.js'

// Static Frikjøring mountains simulate a full descent during construction.
// Keep a few recent seeds per worker. Tours stream terrain around the rider
// and must start with a fresh focus for every verification.
const mountains = new Map()
export function verificationTerrain(seed, endless) {
  if (endless) return createDescent(seed)
  if (mountains.has(seed)) return mountains.get(seed)

  const mountain = createMountain(seed)
  // createMountain already freezes the obstacles and each tree they include.
  Object.freeze(mountain.trees)
  for (const shoot of mountain.shoots) Object.freeze(shoot)
  Object.freeze(mountain.shoots)
  Object.freeze(mountain)
  if (mountains.size === 4) mountains.delete(mountains.keys().next().value)
  mountains.set(seed, mountain)
  return mountain
}
