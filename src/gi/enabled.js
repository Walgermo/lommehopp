import { storage } from '../storage.js'

const TIERS = ['ytelse', 'kvalitet', 'ultra']

/** Resolve graphics tier the same way as graphics.js (URL → storage → kvalitet). */
export function resolveGraphicsTier(search = typeof location !== 'undefined' ? location.search : '') {
  const params = new URLSearchParams(search)
  const fromUrl = params.get('grafikk')
  if (TIERS.includes(fromUrl)) return fromUrl
  const stored = typeof storage !== 'undefined' ? storage.getItem('graphics') : null
  if (TIERS.includes(stored)) return stored
  return 'kvalitet'
}

/**
 * Stadium snow bounce is on by default for kvalitet/ultra (Stian: no lasting opt-ins).
 * ytelse/lav stays lighter. `?gi=0` is a temporary debug escape; `?gi=1` forces on.
 */
export function giEnabled(search = typeof location !== 'undefined' ? location.search : '', tier) {
  const params = new URLSearchParams(search)
  if (params.get('gi') === '0') return false
  if (params.get('gi') === '1') return true
  const t = tier || resolveGraphicsTier(search)
  return t === 'kvalitet' || t === 'ultra'
}
