// One URL-safe pair per stretch of unchanged 60 Hz input. Links contain only
// steering, tilt and jump, never a profile, a claimed time or a room ticket.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const maxTicks = 120 * 60

// Codes 0–17 are digital. Gamepad steering levels between the integers use
// 18–53, only in version 3 tapes, so every older tape decodes as before.
const levels = [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]

export function inputCode({ steer, tilt, jump }) {
  const level = levels.indexOf(steer)
  if (level >= 0) return 18 + level * 6 + (tilt + 1) * 2 + (jump ? 1 : 0)
  return (steer + 1) * 3 + (tilt + 1) + (jump ? 9 : 0)
}

export function readCode(code) {
  if (code >= 18) {
    const c = code - 18
    return { steer: levels[Math.floor(c / 6)], tilt: Math.floor((c % 6) / 2) - 1, jump: c % 2 === 1 }
  }
  return { steer: Math.floor(code % 9 / 3) - 1, tilt: code % 3 - 1, jump: code >= 9 }
}

export function packTape(ticks) {
  let tape = ''
  for (let i = 0; i < ticks.length;) {
    const first = i++
    while (i < first + 64 && ticks[i] === ticks[first]) i++
    tape += alphabet[ticks[first]] + alphabet[i - first - 1]
  }
  return tape
}

export function unpackTape(tape, version = trialVersion) {
  const last = version >= 3 ? 53 : 17
  if (typeof tape !== 'string' || !tape.length || tape.length > maxTicks * 2 || tape.length % 2) return
  const ticks = []
  for (let i = 0; i < tape.length; i += 2) {
    const code = alphabet.indexOf(tape[i])
    const n = alphabet.indexOf(tape[i + 1]) + 1
    if (code < 0 || code > last || !n || ticks.length + n > maxTicks) return
    for (let j = 0; j < n; j++) ticks.push(code)
  }
  return ticks
}

export const trialVersion = 3

export function sectorLink(url, seed, sector, tape, version = trialVersion) {
  return new URL(url).origin + '/fjordrush.html#s' + version + '.' + seed + '.' + sector + '.' + tape
}

export function readChallenge(hash) {
  const parts = /^#s([23])\.([1-9]\d{5})\.([012])\.([\w-]+)$/.exec(hash)
  if (!parts || !unpackTape(parts[4], Number(parts[1]))) return
  return { version: Number(parts[1]), seed: Number(parts[2]), sector: Number(parts[3]), tape: parts[4] }
}

export const sectorTime = (splits, i) => splits[i] == null ? null : splits[i] - (splits[i - 1] ?? 0)

export function mostToGain(splits, best) {
  const gaps = splits.map((_, i) => sectorTime(splits, i) - (best ? sectorTime(best.splits, i) : 0))
  return gaps.indexOf(Math.max(...gaps))
}
