// Each jump has a different brief. Judge the recorded landing, never the
// translated label. A reversal counts only if both directions were banked.
const tests = {
  'Kun salto': (j) => j.flips && !j.turns,
  'Kun skru': (j) => !j.flips && j.turns,
  'Skru med grep': (j) => !j.flips && j.turns && j.grabbed,
  'Salto med grep': (j) => j.flips && !j.turns && j.grabbed,
  'Sats og 540°': (j) => j.pop && Math.abs(j.spins) === 1.5,
  'Kombinasjon med grep': (j) => j.flips && j.turns && j.grabbed,
  'Land baklengs': (j) => j.switchBonus > 0,
  'Skru begge veier': (j) => j.turns > Math.abs(j.spins),
  'Salto og skru': (j) => j.flips && j.turns,
  'Perfekt kombinasjon': (j) => j.flips && j.turns && j.quality === 'Perfekt',
  'Dobbel salto': (j) => Math.abs(j.flips) === 2,
  '720°': (j) => Math.abs(j.spins) === 2,
}
export const styles = Object.keys(tests)
// Adjacent cards (including the wrap) start in mutually exclusive
// families. Mirroring yesterday's tape can never complete today's line.
const lines = [
  ['Kun skru', 'Skru begge veier', 'Perfekt kombinasjon'],
  ['Kun salto', 'Land baklengs', 'Kombinasjon med grep'],
  ['Salto og skru', 'Salto med grep', '720°'],
  ['Skru med grep', 'Sats og 540°', 'Dobbel salto'],
  ['Kun salto', 'Skru begge veier', '720°'],
  ['Kun skru', 'Dobbel salto', 'Skru begge veier'],
  ['Salto med grep', 'Kun skru', 'Perfekt kombinasjon'],
  ['Salto og skru', 'Skru begge veier', 'Salto med grep'],
  ['Kun skru', 'Kombinasjon med grep', 'Dobbel salto'],
  ['Kun salto', 'Skru med grep', 'Sats og 540°'],
  ['Kombinasjon med grep', 'Land baklengs', '720°'],
  ['Skru med grep', 'Salto og skru', 'Skru begge veier'],
  ['Salto med grep', 'Kun skru', 'Dobbel salto'],
  ['Salto og skru', 'Dobbel salto', 'Skru med grep'],
]

export function judgeLine(day) {
  return lines[Math.floor(Date.parse(day) / 86400000) % lines.length]
}

export function meets(target, landing) {
  return Boolean(landing?.points && tests[target](landing))
}

// A medal requires all three in one run. Keep collected styles between days
// even when the next challenge starts. Never modify the ranked result.
export function judgeRecord(storage, key, day, results) {
  let previous
  try {
    previous = JSON.parse(storage.getItem(key))
  } catch {
    // A corrupt local record should not interrupt a run.
  }
  const collected = new Set(styles.filter((s) => previous?.styles?.includes?.(s)))
  const line = judgeLine(day)
  const keyToday = line.join('|')
  const record = {
    day,
    line: keyToday,
    best: previous?.day === day && previous.line === keyToday ? previous.best : 0,
    styles: [...collected],
  }
  if (!results) return record
  const marks = line.map((target, i) => {
    if (!meets(target, results[i])) return false
    collected.add(target)
    return true
  })
  record.styles = [...collected]
  record.best = Math.max(record.best, marks.filter(Boolean).length)
  storage.setItem(key, JSON.stringify(record))
  return { ...record, marks }
}
