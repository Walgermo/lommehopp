// Bronze, silver and gold per discipline. Purely cosmetic: nothing is gated.
// Values come from tools/derive-targets.mjs, which plays each mode through
// the server's replay loops; gold is never above what a scripted log reached
// (test/fixtures/target-witnesses.json, checked by test/progress.test.mjs).
// Scores use each mode's own result units: Fjellside milliseconds (lower is
// better), Hoppbakke decipoints, every other mode points.
import { storage } from './storage.js'
import { decimal, language, t } from './i18n.js'

export const TARGETS = {
  race: { lower: true, tiers: [7150, 6600, 6050] },
  jump: { tiers: [260, 460, 660] },
  tur: { tiers: [790, 1750, 2800] },
  pond: { tiers: [290, 2000, 3800] },
  park: { tiers: [900, 4050, 7200] },
  krasj: { tiers: [2000, 10800, 19600] },
}
// The order a new player is led through the modes.
export const ORDER = ['race', 'jump', 'pond', 'park', 'krasj', 'tur']
export const TIERS = ['Bronse', 'Sølv', 'Gull']
const KEY = 'lh-targets-v1'

const canonical = (mode) =>
  mode === 'fri' || mode === 'tur4' || mode === 'tur5' ? 'tur' : mode === 'krasj2' ? 'krasj' : mode
const beats = (mode, score, target) => (TARGETS[mode].lower ? score <= target : score >= target)

export function tierFor(mode, score) {
  const goal = TARGETS[canonical(mode)]
  if (!goal || !Number.isFinite(score) || score <= 0) return 0
  return goal.tiers.filter((target) => beats(canonical(mode), score, target)).length
}

function read(store) {
  try {
    const value = JSON.parse(store.getItem(KEY))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

// Personal bests by discipline, from this device's finished runs.
export function progress(store = storage) {
  const bests = read(store)
  return Object.fromEntries(
    Object.keys(TARGETS).map((mode) => {
      const best = Number.isFinite(bests[mode]) ? bests[mode] : null
      return [mode, { best, tier: best == null ? 0 : tierFor(mode, best) }]
    }),
  )
}

// The next tier to chase in one mode, or null at gold.
export function nextIn(mode, store = storage) {
  mode = canonical(mode)
  const goal = TARGETS[mode]
  if (!goal) return null
  const { tier } = progress(store)[mode]
  return tier < 3 ? { mode, tier, target: goal.tiers[tier] } : null
}

// Lead through the modes: every bronze first, then silvers, then golds.
export function suggestion(store = storage, except) {
  const all = progress(store)
  for (let tier = 0; tier < 3; tier++)
    for (const mode of ORDER)
      if (mode !== except && all[mode].tier <= tier)
        return { mode, tier: all[mode].tier, target: TARGETS[mode].tiers[all[mode].tier] }
  return null
}

// Store the result each mode already reports (and submits for verification).
// Returns the tier before and after, the next target here and a mode to try
// next. A run without points stores nothing but still shows the next target.
export function recordTarget(mode, score, store = storage) {
  mode = canonical(mode)
  if (!TARGETS[mode] || !Number.isFinite(score) || score < 0) return null
  const bests = read(store)
  const old = bests[mode]
  const before = Number.isFinite(old) ? tierFor(mode, old) : 0
  if (score > 0 && (!Number.isFinite(old) || (TARGETS[mode].lower ? score < old : score > old))) {
    bests[mode] = score
    try {
      store.setItem(KEY, JSON.stringify(bests))
    } catch {
      /* Private mode: the result screen still shows this run's tier. */
    }
  }
  const after = Math.max(before, tierFor(mode, score))
  return { mode, before, after, next: nextIn(mode, store), elsewhere: after ? suggestion(store, mode) : null }
}

export function formatTarget(mode, value) {
  mode = canonical(mode)
  if (mode === 'race') {
    const seconds = Math.floor(value / 1000)
    return (
      Math.floor(seconds / 60) +
      ':' +
      String(seconds % 60).padStart(2, '0') +
      decimal +
      String(Math.floor(value / 10) % 100).padStart(2, '0')
    )
  }
  if (mode === 'jump') return (value / 10).toFixed(1).replace('.', decimal) + ' p'
  return value.toLocaleString(language) + ' p'
}

// "Sølv: under 1:02,30" / "Gull: 1 500 p".
export function describe({ mode, tier, target }) {
  const prefix = TARGETS[canonical(mode)].lower ? t('under ') : ''
  return t(TIERS[tier]) + ': ' + prefix + formatTarget(mode, target)
}
