import { t as tr } from './i18n.js'
import { recordFinishedRun, markDoneForToday, downloadReminder } from './habit.js'
import { showTargets } from './progress-ui.js'

// Shared result-panel actions for standalone courses.
export function bindHabitResults({ mode, getScore, path, version }) {
  const $ = (id) => document.getElementById(id)
  const params = new URLSearchParams(location.search)
  const beat = version && params.get('v') !== version ? 0 : Number(params.get('beat'))
  const target = Number.isFinite(beat) && beat > 0 ? beat : 0
  if (target) {
    const banner = document.createElement('p')
    banner.id = 'habitBeat'
    banner.className = 'habitNext'
    banner.textContent = tr('Slå ') + target.toLocaleString() + ' p'
    $('results')?.querySelector('small, #verdict')?.before(banner)
  }

  function show(score, record) {
    const habit = recordFinishedRun(mode, { score, best: record, won: score > 0 })
    showTargets(habit.targets)
    const next = $('habitNext')
    if (next && habit.next) {
      next.hidden = false
      $('habitNextReason').textContent = habit.next.reason
      const link = $('habitNextLink')
      link.textContent = habit.next.label
      link.href = habit.next.href
    }
    for (const id of ['habitDone', 'habitRemind']) {
      const el = $(id)
      if (el) el.hidden = false
    }
    const share = $('share')
    if (share) share.hidden = !(score > 0)
    const duel = $('duelResult')
    if (duel && target) {
      duel.hidden = false
      duel.textContent =
        score === target
          ? tr('Uavgjort!')
          : score > target
            ? tr('Du vant med ') + (score - target).toLocaleString() + ' p!'
            : tr('Du manglet ') + (target - score).toLocaleString() + ' p.'
    }
    return habit
  }

  $('habitDone')?.addEventListener('click', () => {
    markDoneForToday()
    $('habitNext').hidden = true
    $('habitDone').hidden = true
    $('habitRemind').hidden = true
    const verdict = $('verdict')
    if (verdict) verdict.textContent = tr('Ferdig for i dag')
  })
  $('habitRemind')?.addEventListener('click', () => downloadReminder(mode))
  $('share')?.addEventListener('click', async () => {
    const score = getScore()
    if (!(score > 0)) return
    const url = location.origin + path + '?beat=' + score + (version ? '&v=' + version : '')
    const challenge = {
      url,
      title: 'Lommehopp',
      text: tr('Jeg fikk ') + score.toLocaleString() + tr(' p. Slår du meg?'),
    }
    try {
      if (navigator.share) await navigator.share(challenge)
      else {
        await navigator.clipboard.writeText(challenge.url)
        const status = $('status')
        if (status) status.textContent = tr('Lenke kopiert')
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        try {
          await navigator.clipboard.writeText(challenge.url)
          const status = $('status')
          if (status) status.textContent = tr('Lenke kopiert')
        } catch {
          /* ignore */
        }
      }
    }
  })

  return { show, target }
}
