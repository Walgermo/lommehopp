// The listener travels with the head, facing down the skis. Keep the last
// heading while tumbling, so that the stereo image doesn't spin with the toy.
export function snowField(head, yaw) {
  const c = Math.cos(yaw),
    d = Math.sin(yaw)
  // Two overlapping halves preserve the width of a flow wrapping around us.
  // Positive Z is behind the default Web Audio listener.
  const sides = [-1, 1].map((side) => ({ side, power: 0, x: 0, y: 0, z: 0, near: 0, speed: 0 }))
  return {
    add(p, y) {
      const velocity2 = p.v * p.v + p.vx * p.vx
      if (p.rest || !velocity2) return
      const dx = p.x - head.x,
        dy = y - head.y,
        ds = p.s + head.z
      const x = c * dx - d * ds,
        z = -c * ds - d * dx
      // Sum projected kinetic energy, attenuated per parcel before averaging.
      // A soft radius avoids a singularity when the head is in the snow.
      const near = 1 / (1 + (x * x + dy * dy + z * z) / 10)
      const power = p.mass * p.weight * velocity2 * near
      const split = Math.tanh(x * 1.7)
      const speed = Math.sqrt(velocity2)
      for (const a of sides) {
        const w = power * 0.5 * (1 + a.side * split)
        a.power += w
        a.x += w * x
        a.y += w * dy
        a.z += w * z
        a.near += w * near
        a.speed += w * speed
      }
    },
    mix(fade = 1) {
      return sides.map((a) => {
        if (!a.power) return null
        const k = 1 / a.power
        return {
          x: a.x * k + a.side * 0.24,
          y: a.y * k,
          z: a.z * k,
          presence: a.near * k,
          speed: Math.min(1, (a.speed * k) / 10),
          level: fade * Math.sqrt(a.power / (180 + a.power)),
        }
      })
    },
  }
}

// Duck only the score. Sum energy from both sides so a centred slide
// doesn't cancel out, and leave distant or almost stationary snow alone.
export function slideMusicLevel(sides) {
  let energy = 0
  if (sides)
    for (const a of sides) {
      if (a) energy += a.level ** 2 * (0.25 + 0.75 * a.presence)
    }
  const danger = Math.min(1, Math.max(0, (energy - 0.018) / 0.64))
  const dB = 15 * danger * danger * (3 - 2 * danger)
  return 10 ** (-dB / 20)
}

// Two spatial sources for the entire slide, never a node per grain.
// Use manual distance loss above instead of applying it twice via PannerNode.
export function snowMixer(ctx, bus, air, snow, recording) {
  const sources = []
  let idleTimer
  function channel(i) {
    const spatial = ctx.createPanner()
    spatial.panningModel = 'HRTF'
    spatial.rolloffFactor = 0
    const out = ctx.createGain()
    out.gain.value = 0
    out.connect(spatial).connect(bus)
    const players = []
    function layer(buffer, offset, lowCut = 0) {
      const player = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        gain = ctx.createGain()
      player.buffer = buffer
      player.loop = true
      filter.type = 'lowpass'
      filter.Q.value = -1
      gain.gain.value = 0
      players.push(player)
      if (lowCut) {
        const highpass = ctx.createBiquadFilter()
        highpass.type = 'highpass'
        highpass.frequency.value = lowCut
        player.connect(highpass).connect(filter)
      } else player.connect(filter)
      filter.connect(gain).connect(out)
      player.start(0, offset * buffer.duration)
      return (volume, hz, rate, t) => {
        gain.gain.setTargetAtTime(volume, t, 0.055)
        filter.frequency.setTargetAtTime(hz, t, 0.06)
        player.playbackRate.setTargetAtTime(rate, t, 0.09)
      }
    }
    const rumble = layer(air, i ? 0.63 : 0.14),
      grains = layer(snow, i ? 0.23 : 0.78, 460),
      powder = layer(air, i ? 0.32 : 0.89, 185)
    let rush,
      wasPlaying = false
    function play(a, slow, stop) {
      const t = ctx.currentTime
      if (!a) {
        if (wasPlaying) out.gain.setTargetAtTime(0, t, stop ? 0.012 : 0.085)
        wasPlaying = false
        return
      }
      if (!rush && recording()) rush = layer(recording(), i ? 0.54 : 0.07, 210)
      const { x, y, z, speed, presence, level } = a
      const tau = wasPlaying ? 0.045 : 0.004
      spatial.positionX.setTargetAtTime(x, t, tau)
      spatial.positionY.setTargetAtTime(y, t, tau)
      spatial.positionZ.setTargetAtTime(z, t, tau)
      const rate = (0.53 + 0.45 * speed) * (slow ? 0.78 : 1)
      // First the muffled roll, then the rushing snow and individual grains.
      rumble(0.43 + 0.28 * speed, 83 + 81 * speed + 69 * presence, rate, t)
      powder(0.08 + 0.09 * speed, 372 + 1280 * presence, rate * 0.83, t)
      rush?.(0.19 + 0.37 * presence, 445 + 2660 * presence, rate * 0.87, t)
      grains((rush ? 0.12 : 0.28) + 0.72 * presence * speed, 522 + 4460 * presence ** 2, rate * 1.12, t)
      out.gain.setTargetAtTime(level, t, wasPlaying ? 0.16 : 0.2)
      wasPlaying = true
    }
    function close() {
      for (const player of players) player.stop()
      spatial.disconnect()
    }
    return { play, close }
  }
  return (mix, slow = false, stop = false) => {
    if (mix?.some(Boolean)) {
      if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = null
      }
      if (!sources.length) sources.push(channel(0), channel(1))
    } else {
      if (!sources.length || idleTimer) return
      // Release the convolver and loop players after the tail has faded.
      idleTimer = setTimeout(
        () => {
          for (const source of sources) source.close()
          sources.length = 0
          idleTimer = null
        },
        stop ? 120 : 650,
      )
    }
    for (let i = 0; i < 2; i++) sources[i].play(mix?.[i], slow, stop)
  }
}
