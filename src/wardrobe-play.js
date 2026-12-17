import { unlockedColors } from './rewards.js'
import { normalizeWardrobe, readWardrobe, starter, tabs } from './wardrobe.js'

export function available(index) {
  return index < 8 || unlockedColors().includes(index)
}

// Preserve saved colors when switching profiles or playing offline.
export function playable(outfit) {
  const copy = structuredClone(outfit)
  for (const key of tabs) {
    if (!available(copy.colors[key])) copy.colors[key] = starter().colors[key]
  }
  return copy
}

export function playableWardrobe() {
  const value = readWardrobe()
  if (value.outfit) value.outfit = playable(value.outfit)
  return normalizeWardrobe(value)
}
