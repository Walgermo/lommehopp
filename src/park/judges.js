// Each jump has a different brief. Judge the recorded landing, never the
// translated label. A reversal counts only if both directions were banked.
const tests = {
  'Kun salto': (j) => j.flips && !j.turns,
  'Kun skru': (j) => !j.flips && j.turns,
  'Land baklengs': (j) => j.switchBonus > 0,
  'Skru begge veier': (j) => j.turns > Math.abs(j.spins),
  'Salto og skru': (j) => j.flips && j.turns,
  'Perfekt kombinasjon': (j) => j.flips && j.turns && j.quality === 'Perfekt',
  'Dobbel salto': (j) => Math.abs(j.flips) === 2,
  '720°': (j) => Math.abs(j.spins) === 2,
}
export const styles = Object.keys(tests)
const lines = [
  ['Land baklengs', 'Skru begge veier', 'Perfekt kombinasjon'],
  ['Kun skru', 'Salto og skru', 'Dobbel salto'],
  ['Kun salto', 'Kun skru', 'Perfekt kombinasjon'],
  ['Kun skru', 'Dobbel salto', 'Skru begge veier'],
  ['Kun salto', 'Skru begge veier', '720°'],
  ['Salto og skru', 'Kun salto', '720°'],
  ['Kun skru', 'Land baklengs', 'Salto og skru'],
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
  const record = {
    day,
    best: previous?.day === day ? previous.best : 0,
    styles: [...collected],
  }
  if (!results) return record
  const marks = judgeLine(day).map((target, i) => {
    if (!meets(target, results[i])) return false
    collected.add(target)
    return true
  })
  record.styles = [...collected]
  record.best = Math.max(record.best, marks.filter(Boolean).length)
  storage.setItem(key, JSON.stringify(record))
  return { ...record, marks }
}
