// Touch only. The pad produces the same one-shot impulse and signed pitch
// as Space and the arrow keys. Durations use the recorded simulation clock.
export function hopPad() {
  let finger = null,
    origin = 0,
    direction = 1
  let impulse = false,
    liftAt = 0,
    tapUntil = 0

  function clear() {
    finger = null
    impulse = false
    tapUntil = 0
  }

  function down(id, y, run) {
    if (finger !== null) return false
    finger = id
    origin = y
    direction = 1
    impulse = true
    // Ground and coyote taps hop. A tap during flight still queues the hop
    // for landing buffer, and also gives a short pitch correction.
    const grounded = !run.air
    liftAt = run.tick + (grounded ? 10 : 0)
    tapUntil = grounded ? 0 : run.tick + 9
    return true
  }

  function move(id, y) {
    if (id !== finger) return
    // Separate thresholds filter thumb jitter near the switch point.
    if (origin - y > 16) direction = -1
    else if (origin - y < 7) direction = 1
  }

  function release(id, cancelled) {
    if (id !== finger) return
    if (cancelled) clear()
    else finger = null
  }

  return {
    down,
    move,
    release,
    clear,
    takeImpulse() {
      const hop = impulse
      impulse = false
      return hop
    },
    pitch(run) {
      if (!run.air || run.s <= 1) return 0
      if (finger === null) return run.tick < tapUntil ? direction : 0
      return direction < 0 || run.tick >= liftAt ? direction : 0
    },
  }
}
