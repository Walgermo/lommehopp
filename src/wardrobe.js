// Only cosmetic IDs cross the storage boundary. Keep this module free of
// Three.js and the DOM so the profile API can validate the very same schema.
import { models } from './models.js'
import { storage } from './storage.js'

export const wardrobeKey = 'lommehopp-wardrobe-v1'
export const bodies = ['modern', 'classic', 'alpine']
export const palette = [
  '#ec291a',
  '#ffae13',
  '#f8f3df',
  '#0d956c',
  '#1561ee',
  '#6f48ca',
  '#ed5f92',
  '#101e32',
  '#48f5d1',
  '#382278',
  '#d99428',
]
export const dyes = ['#1351de', '#099675', '#14243a']
export const tabs = ['suit', 'head', 'goggles', 'lamp', 'gloves', 'boots', 'bindings', 'skis']

export function starter() {
  return {
    version: 2,
    body: 0,
    ...Object.fromEntries(tabs.map((k) => [k, 0])),
    colors: { suit: 0, head: 0, goggles: 1, lamp: 7, gloves: 7, boots: 7, bindings: 2, skis: 7 },
  }
}

const index = (n, count) => Number.isInteger(n) && n >= 0 && n < count

export function normalizeOutfit(input) {
  if (input?.version !== 2 || !index(input.body, bodies.length)) return null
  const outfit = starter()
  outfit.body = input.body
  for (const part of tabs) {
    if (!index(input[part], 3) || !index(input.colors?.[part], palette.length)) return null
    outfit[part] = input[part]
    outfit.colors[part] = input.colors[part]
  }
  return outfit
}

export function normalizeWardrobe(value) {
  const outfit = normalizeOutfit(value?.outfit)
  const model = outfit
    ? bodies[outfit.body]
    : typeof value?.model === 'string' && Object.hasOwn(models, value.model)
      ? value.model
      : 'modern'
  const color = outfit
    ? palette[outfit.colors.suit]
    : dyes.includes(value?.color)
      ? value.color
      : models[model][2]
  const slots = Array.from({ length: 3 }, (_, i) => normalizeOutfit(value?.slots?.[i]))
  return { model, color, outfit, slots }
}

function parsed(key) {
  try {
    return JSON.parse(storage.getItem(key))
  } catch {
    return null
  }
}

export function readWardrobe() {
  const stored = parsed(wardrobeKey)
  if (stored) return normalizeWardrobe(stored)
  const model = storage.getItem('jumperType')
  const color = storage.getItem('suit-' + model)
  return normalizeWardrobe({ model, color, slots: parsed('lommehopp-skistue-demo-v2') })
}

export function saveWardrobe(value) {
  const wardrobe = normalizeWardrobe(value)
  storage.setItem(wardrobeKey, JSON.stringify(wardrobe))
  storage.setItem('jumperType', wardrobe.model)
  if (!wardrobe.outfit) storage.setItem('suit-' + wardrobe.model, wardrobe.color)
  window.dispatchEvent(new CustomEvent('wardrobechange', { detail: wardrobe }))
  return wardrobe
}
