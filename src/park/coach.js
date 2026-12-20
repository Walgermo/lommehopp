import { t as tr } from '../i18n.js'
import { storage } from '../storage.js'
import { judgeLine, judgeRecord, styles } from './judges.js'

export const english = {
  'Skru med grep': 'Spin with grab',
  'Salto med grep': 'Flip with grab',
  'Kombinasjon med grep': 'Combo with grab',
  'Sats og 540°': 'Pop and 540°',
  'Skru uten salto og hold Grep i lufta.': 'Spin without flipping and hold Grab in the air.',
  'Ta en salto uten skru og hold Grep i lufta.': 'Flip without spinning and hold Grab in the air.',
  'Kombiner salto og skru. Hold Grep før du lander.': 'Flip and spin together. Hold Grab before landing.',
  'Sats ved kanten og skru halvannen runde.': 'Pop at the lip and spin one and a half turns.',
  'Trykk på nytt i lufta og hold Grep i 0,2 s for å gripe rundt knærne. Grep gir merker, men ingen ekstra poeng.':
    'Press again in the air and hold Grab for 0.2 s to grab your knees. Grabs earn stamps without changing the score.',
  'Grønt betyr trygg landing. Slipp ved stjernen for perfekt landing. Under øving viser gullfeltet når du skal slippe.':
    'Green means safe. Release on the star for a perfect landing. In practice, aim for the gold band.',
  Grep: 'Grab',
  'Perfekt slipp': 'Perfect release',
  '{0} ms for tidlig': '{0} ms early',
  '{0} ms for sent': '{0} ms late',
  'Slipp pilene før landing': 'Release the arrows before landing',
  'Øv på timingen': 'Practise the timing',
  'Øv på hopp {0} igjen': 'Retry jump {0}',
  'Prøv {0}': 'Try {0}',
  Variasjon: 'Variety',
  'Velg Øv ved et hopp for å prøve det på nytt uten å endre poengsummen.':
    'Choose Practice on any jump to retry it without changing your score.',
  'Dagens dommerkort': 'Daily scorecard',
  'Få alle tre merkene i samme runde. Dommerne gir ingen ekstra poeng.':
    'Earn all three stamps in a single run. Stamps are separate from your score.',
  'Kun salto': 'Flip only',
  'Kun skru': 'Spin only',
  'Land baklengs': 'Land switch',
  'Skru begge veier': 'Spin both ways',
  'Salto og skru': 'Flip and spin',
  'Perfekt kombinasjon': 'Perfect flip and spin',
  'Dobbel salto': 'Double flip',
  'Stiler samlet': 'Styles collected',
  'Dagens beste': 'Best today',
  'Kort fullført': 'Card complete',
  'Øving uten lagring': 'Unranked practice',
  'Øv igjen': 'Practice again',
  Øv: 'Practice',
  'Øv på hopp {0}': 'Practice jump {0}',
  'Til resultatene': 'Back to results',
  'Forrige slipp': 'Last release',
  'Utrygg landing': 'Unsafe landing',
  'Treff grønt før landing': 'Aim for green before landing',
  Øving: 'Practice',
  'Fri skru uten salto. En halv runde er nok.': 'Spin without flipping. A half turn counts.',
  'Ta en salto uten å skru.': 'Flip without spinning.',
  'Land stødig eller perfekt med ryggen først.': 'Land backwards with a steady or perfect grade.',
  'Skru minst 180° hver vei i samme hopp.': 'Spin at least 180° each way on the same jump.',
  'Hold én pil på hver side samtidig.': 'Hold one flip and one spin control together.',
  'Kombiner salto og skru med perfekt landing.': 'Combine a flip and a spin with a perfect landing.',
  'Ta to saltoer i samme hopp.': 'Complete two flips on the same jump.',
  'Skru to hele runder samme vei.': 'Spin two full turns in the same direction.',
}

const tips = {
  'Skru med grep': 'Skru uten salto og hold Grep i lufta.',
  'Salto med grep': 'Ta en salto uten skru og hold Grep i lufta.',
  'Kombinasjon med grep': 'Kombiner salto og skru. Hold Grep før du lander.',
  'Sats og 540°': 'Sats ved kanten og skru halvannen runde.',
  'Kun skru': 'Fri skru uten salto. En halv runde er nok.',
  'Kun salto': 'Ta en salto uten å skru.',
  'Land baklengs': 'Land stødig eller perfekt med ryggen først.',
  'Skru begge veier': 'Skru minst 180° hver vei i samme hopp.',
  'Salto og skru': 'Hold én pil på hver side samtidig.',
  'Perfekt kombinasjon': 'Kombiner salto og skru med perfekt landing.',
  'Dobbel salto': 'Ta to saltoer i samme hopp.',
  '720°': 'Skru to hele runder samme vei.',
}

export function scorecard($) {
  const show = () => {
    $('judgeBack').textContent = $('results').open ? tr('Til resultatene') : tr('Til bakken')
    $('judges').showModal()
  }
  $('judgePreview').onclick = $('judgeSummary').onclick = show
  $('judgeBack').onclick = () => $('judges').close()

  return (player, day, results) => {
    const record = judgeRecord(storage, 'park-stamps-v1-' + player, day, results)
    const line = judgeLine(day)
    const title = tr('Dagens dommerkort')
    $('judgePreview').textContent = title + ' · ' + record.best + '/3  ›'
    $('judgeBest').textContent = tr('Dagens beste') + ' · ' + record.best + '/3'
    $('judgeList').replaceChildren(
      ...line.map((style, i) => {
        const item = document.createElement('li')
        const label = document.createElement('span')
        label.textContent = (record.marks?.[i] ? '✓ ' : '') + tr(style)
        const tip = document.createElement('i')
        tip.textContent = tr(tips[style])
        label.append(tip)
        item.append(label)
        return item
      }),
    )
    $('stampList').textContent =
      tr('Stiler samlet') +
      ' · ' +
      record.styles.length +
      '/' +
      styles.length +
      (record.styles.length ? ' · ' + record.styles.map((s) => tr(s)).join(' · ') : '')
    if (results) {
      const count = record.marks.filter(Boolean).length
      $('judgeSummary').textContent =
        (count === 3 ? '✓ ' + tr('Kort fullført') : title) + ' · ' + count + '/3  ›'
    }
    return { line, marks: record.marks }
  }
}
