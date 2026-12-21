// Compact target display shared by every results panel and the mode picker.
import { t } from './i18n.js'
import { TIERS, describe, progress, suggestion } from './progress.js'
import { modeHref, modeLabel } from './habit.js'
import './progress.css'

function pips(tier) {
  const box = document.createElement('span')
  box.className = 'targetPips'
  box.setAttribute('role', 'img')
  box.setAttribute('aria-label', tier ? t(TIERS[tier - 1]) : t('Ingen medalje ennå'))
  for (let i = 0; i < 3; i++) {
    const pip = document.createElement('i')
    pip.dataset.tier = i
    pip.classList.toggle('on', i < tier)
    box.append(pip)
  }
  return box
}

// Before the habit line: medals here, the next target here, and where to go next.
export function showTargets(result, anchor = document.getElementById('habitNext')) {
  const old = document.getElementById('targetLine')
  if (!result || !anchor) return void old?.remove()
  const line = document.createElement('p')
  line.id = 'targetLine'
  line.className = 'targetLine'
  line.append(pips(result.after))
  const text = document.createElement('span')
  if (result.after > result.before) text.textContent = t('Ny medalje: ') + t(TIERS[result.after - 1]) + '!'
  else if (result.next) text.textContent = t('Neste mål · ') + describe(result.next)
  else text.textContent = t('Gull i alle mål her')
  line.append(text)
  const next = result.after > result.before && result.next ? result.next : null
  const away = result.elsewhere
  if (next) {
    const more = document.createElement('small')
    more.textContent = t('Neste mål · ') + describe(next)
    line.append(more)
  } else if (away && (!result.next || result.after > result.before)) {
    const link = document.createElement('a')
    link.href = modeHref(away.mode)
    link.textContent = modeLabel(away.mode) + ' · ' + describe(away)
    line.append(link)
  }
  if (old) old.replaceWith(line)
  else anchor.before(line)
}

// Medal pips on each mode card, and one "next target" tag on the suggestion.
const cards = {
  race: 'fjellside',
  jump: 'hoppbakke',
  tur: 'fri',
  park: 'triksparken',
  pond: 'vannsklie',
  krasj: 'krasj',
}
export function decoratePicker(root = document) {
  const all = progress()
  const next = suggestion()
  for (const [mode, preview] of Object.entries(cards)) {
    const card = root.querySelector('[data-preview="' + preview + '"]')
    if (!card) continue
    card.querySelector('.targetCard')?.remove()
    const tag = document.createElement('span')
    tag.className = 'targetCard'
    tag.append(pips(all[mode].tier))
    if (next?.mode === mode) {
      const label = document.createElement('b')
      label.textContent = t('Neste · ') + describe(next)
      tag.append(label)
      tag.title = t('Neste mål')
    }
    card.append(tag)
  }
}
