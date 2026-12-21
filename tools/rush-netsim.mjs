// Measure Fjordrush own-rider responsiveness over a simulated network:
// a real RushRoom and a client in one process, virtual time, configurable
// round trip, jitter and loss. Compares today's playback-only client with
// the predicting client. Usage: node tools/rush-netsim.mjs [--json]
import { measure } from '../test/rush-net.mjs'

const rows = []
for (const rtt of [0, 60, 150, 300]) {
  for (const [jitter, loss] of [
    [0, 0],
    [rtt / 4, 0.02],
  ]) {
    rows.push({
      rtt,
      jitter,
      loss,
      before: measure({ rtt, jitter, loss, predict: false }),
      after: measure({ rtt, jitter, loss, predict: true }),
    })
  }
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1))
else {
  const f = (n, d = 0) => (n === undefined || Number.isNaN(n) ? '–' : n.toFixed(d))
  console.log(
    'RTT ms | jitter ms | loss | input→motion ms (before → after) | shown vs room now, ms | own pos error vs room same tick, mean/max cm | corrections | steps/frame',
  )
  for (const { rtt, jitter, loss, before: b, after: a } of rows) {
    console.log(
      [
        rtt,
        f(jitter),
        loss,
        `${f(b.onset)} → ${f(a.onset)}  (5 cm: ${f(b.visible)} → ${f(a.visible)})`,
        `${f(b.lead)} → ${f(a.lead)}`,
        `${f(b.mean * 100, 2)}/${f(b.max * 100, 1)} → ${f(a.mean * 100, 2)}/${f(a.max * 100, 1)}`,
        `${a.corrections} (mean ${f(a.correction * 100, 2)} cm)`,
        f(a.stepsPerFrame, 2),
      ].join(' | '),
    )
  }
}
