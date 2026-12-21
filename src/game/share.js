// Share a result: the challenge link and card from /api/challenge.

import { language, t as tr } from '../i18n.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { jump, free, endless, mountain, rankingQuery, clock } from './discipline.js'

export let challenge

export function bindShare() {
  $('share').onclick = async () => {
    const menu = $('shareMenu'),
      note = $('shareNote'),
      card = $('card')
    const token = session.attempt
    card.hidden = $('shareActions').hidden = $('linkBox').hidden = true
    $('copyLink').textContent = tr('Kopier lenke')
    note.textContent = tr('Kontrollerer resultatet og lager kortet …')
    menu.showModal()
    try {
      const response = await fetch('/api/challenge' + rankingQuery, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start: session.start,
          inputs: session.inputs,
          ticks: endless ? session.frames.length : undefined,
        }),
      })
      const data = await response.json()
      if (token !== session.attempt) return
      if (!response.ok) {
        note.textContent = tr(data.error)
        return
      }
      const locale = language === 'en' ? '?lang=en' : ''
      challenge = {
        url: location.origin + data.path + locale,
        title: 'Lommehopp',
        text: free
          ? tr('Jeg fikk ') + clock(data.ms) + tr(' på ') + mountain.name + tr('. Slår du meg i frikjøring?')
          : jump
            ? tr('Jeg fikk ') + clock(data.ms) + tr(' i Hagehoppet. Slår du meg?')
            : tr('Jeg kjørte Granskaret på ') + clock(data.ms) + tr('. Slår du tiden min?'),
      }
      card.src = data.path + '.png' + locale
      await card.decode()
      if (token !== session.attempt) return
      card.hidden = $('shareActions').hidden = false
      $('nativeShare').hidden = !navigator.share
      $('linkBox').value = challenge.url
      $('download').href = card.src
      $('download').download = 'Lommehopp-' + data.ms + '.png'
      note.textContent = /^(localhost|127[.]|0[.]0[.]0[.]0)/.test(location.hostname)
        ? tr('Lenken virker bare på denne maskinen. Du kan dele bildet nå.')
        : tr('Lenken åpner bakken med resultatet ditt som mål. Navnet følger ikke med.')
    } catch {
      note.textContent = tr('Klarte ikke å lage kortet. Lukk og prøv igjen.')
    }
  }
  $('copyLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText(challenge.url)
      $('copyLink').textContent = tr('Lenke kopiert')
    } catch {
      $('linkBox').hidden = false
      $('linkBox').select()
    }
  }
  $('nativeShare').onclick = async () => {
    try {
      await navigator.share(challenge)
    } catch (err) {
      if (err.name !== 'AbortError') $('shareNote').textContent = tr('Kopier lenken for å dele.')
    }
  }
}
