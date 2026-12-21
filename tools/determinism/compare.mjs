// Shared by the Node/Bun check and the browser harness: replay each golden
// log, list every field that differs from the pin, and separately every
// difference that reaches a score, time, tick count or outcome.
import { replay, scoreDifferences, engineFingerprint } from '../../test/golden/replay.mjs'

export async function compare(suites) {
  const mismatches = [],
    scores = []
  const hashes = {}
  let runs = 0
  for (const [mode, list] of Object.entries(suites))
    for (const { expect, ...log } of list) {
      runs++
      const id = mode + '/' + log.name
      const got = replay(log)
      hashes[id] = [got.hash, got.fallHash].filter(Boolean).join(' ')
      for (const key of new Set([...Object.keys(expect), ...Object.keys(got)]))
        if (JSON.stringify(got[key]) !== JSON.stringify(expect[key]))
          mismatches.push(
            `${id} ${key}: ${JSON.stringify(got[key])} != ${JSON.stringify(expect[key])}`.slice(0, 400),
          )
      const off = scoreDifferences(got, expect)
      if (off.length) scores.push(id + ' ' + off.join(' '))
    }
  const exact = runs - new Set(mismatches.map((m) => m.split(' ')[0])).size
  return {
    runs,
    mismatches,
    scores,
    hashes,
    fingerprint: engineFingerprint(),
    summary: `${exact}/${runs} golden logs bit-identical, ${runs - scores.length}/${runs} identical in every score, time and outcome`,
  }
}
