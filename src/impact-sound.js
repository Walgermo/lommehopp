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
  const rock = modes(0.26, [
    [143, 0.41, 0.031],
    [267, 0.28, 0.021],
    [412, 0.18, 0.018],
    [921, 0.18, 0.012],
    [1976, 0.11, 0.007],
    [2957, 0.08, 0.005],
  ])
  const stone = rock.getChannelData(0)
  const grit = air.getChannelData(0)
  for (const [time, level, decay] of [
    [0, 0.5, 0.007],
    [0.009, 0.39, 0.011],
    [0.032, 0.25, 0.008],
    [0.078, 0.16, 0.007],
    [0.136, 0.09, 0.005],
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
