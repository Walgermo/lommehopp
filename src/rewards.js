import { storage } from './storage.js'

import { colorsFor } from './goals.js'
const key = 'lh-profile-v1'
export function currentProfile() {
  try {
    const value = JSON.parse(storage.getItem(key))
    return typeof value?.id === 'string' &&
      value.id &&
      value.best &&
      typeof value.best === 'object' &&
      Number.isInteger(value.days)
      ? value
      : null
  } catch {
    return null
  }
}

export function unlockedColors() {
  return colorsFor(currentProfile())
}

export function cacheProfile(value) {
  storage.setItem(key, JSON.stringify(value))
  globalThis.window?.dispatchEvent(new Event('profilechange'))
}
export function forgetProfile() {
  // A recovered key only works with the profile it was issued for.
  if (storage.getItem('lh-player-v1')?.startsWith('lh1.')) storage.setItem('lh-player-v1', '')
  cacheProfile(null)
}
export function receiveProgress({ progress, syncFailed }) {
  const current = currentProfile()
  if (!current) return
  if (syncFailed) {
    storage.setItem('lh-sync-error', '1')
    return
  }
  if (progress?.id !== current.id) return
  const before = unlockedColors()
  const best = { ...current.best }
  for (const [mode, value] of Object.entries(progress.best)) {
    best[mode] = !best[mode] ? value : (mode === 'race' ? Math.min : Math.max)(value, best[mode])
  }
  const next = { ...current, best }
  if (progress.days >= current.days) Object.assign(next, { days: progress.days, last: progress.last })
  const tour = best.tur5 ? 'tur5' : best.tur4 ? 'tur4' : 'tur'
  if (progress.best[tour] && progress.best[tour] === best[tour]) next.seed = progress.seed
  cacheProfile(next)
  const unlocked = unlockedColors().filter((id) => !before.includes(id))
  if (!unlocked.length || !globalThis.document) return
  const toast = document.createElement('output')
  toast.className = 'rewardToast'
  toast.textContent =
    '★ Ny farge i Skistua · ' + unlocked.map((id) => ['Nordlys', 'Midnatt', 'Gull'][id - 8]).join(' + ')
  ;(document.querySelector('dialog[open]') || document.body).append(toast)
  setTimeout(() => toast.remove(), 4400)
}
