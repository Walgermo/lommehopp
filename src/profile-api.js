import { t as tr } from './i18n.js'
import { player } from './ranking.js'
import { playableWardrobe, playable } from './wardrobe-play.js'

export async function profileRequest(action, body = {}, key = player()) {
  const response = await fetch('/api/profile', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...body }),
    signal: AbortSignal.timeout(body.email ? 20000 : 8500),
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(Error(tr(data.error)), { status: response.status })
  if (action === 'login') return data
  return action === 'rush' ? data.ticket : data.profile
}

// After deletion, keep local designs but only register colors available to a new player.
export function initialWardrobe() {
  const wardrobe = playableWardrobe()
  wardrobe.slots = wardrobe.slots.map((item) => item && playable(item))
  return wardrobe
}
