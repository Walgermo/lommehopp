// A sideways graze carries less impact energy than a head-on stop.
// This describes the contact, not any medical estimate of injury.
export function reaction(r, contact) {
  if (!contact) return null
  const hit = Math.max(0, contact.impact)
  const speed = contact.speed
  const amount = r.jump ? hit + Math.min(6, Math.abs(r.error) * 8) : hit + 0.12 * speed
  const level = amount < 6 ? 0 : amount < 14 ? 1 : 2
  const variant = ((r.tick + Math.round(Math.abs(r.x) * 8)) % 2) + 1
  return {
    level,
    voice: ['puff', 'cry', 'yell'][level] + variant,
    force: Math.min(1, 0.18 + amount / 22),
    pan: Math.max(-0.66, Math.min(0.66, -contact.normal.x * 0.61)),
    surface: contact.hit?.[2] ?? 'snow',
    separate: contact.separate,
  }
}

export function makeRockImpact({ modes, air }) {
  // A ski striking stone. The edge snaps, then the base flexes under load.
  // Bake the short, uneven chatter into the same hit for nearby riders too.
  const rock = modes(0.2, [
    [122, 0.35, 0.028],
    [219, 0.27, 0.021],
    [376, 0.18, 0.015],
    [851, 0.17, 0.009],
    [1823, 0.14, 0.006],
    [3247, 0.09, 0.004],
  ])
  const stone = rock.getChannelData(0)
  const grit = air.getChannelData(0)
  for (const [time, level, decay] of [
    [0, 0.5, 0.007],
    [0.013, 0.33, 0.011],
    [0.037, 0.22, 0.008],
    [0.064, 0.16, 0.007],
    [0.108, 0.09, 0.005],
  ]) {
    const start = Math.round(time * rock.sampleRate)
    const damp = Math.exp(-1 / (decay * rock.sampleRate))
    let grain = 0
    for (let i = start, gain = level; gain > 0.0001 && i < stone.length; i++, gain *= damp) {
      grain += 0.42 * (grit[i] - grain)
      stone[i] += gain * grain
    }
  }
  return rock
}
