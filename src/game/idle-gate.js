// A placement (including a slider change between frames) creates a new
// run. Keep drawing while it settles, then refresh late assets once a second.
export function idleGate() {
  let previous, since, drawn
  return (now, session, quiet, steering) => {
    if (
      !quiet ||
      session.mode !== 'ready' ||
      session.resized ||
      session.pullback ||
      session.drag ||
      steering
    ) {
      previous = null
      return false
    }
    if (session.r !== previous) {
      previous = session.r
      since = now
    }
    if (now - since >= 750 && now - drawn < 1000) return true
    drawn = now
    return false
  }
}
