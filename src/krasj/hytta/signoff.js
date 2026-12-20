import { OBJECTS } from './layout.js'

export const TV = OBJECTS.find((o) => o.kind === 'television')
// Wall-clock seconds. The supplied clip shows the rug crossing at 8.5–11.9s.
export const RUG_START = 8.5
export const STATIC_AT = 3.4
export const OFF_AT = STATIC_AT + 0.54
export const RESUME_AT = OFF_AT + 0.41

// A tick can break several props. Only the jumper has source -1.
export function directTVHit(events, first) {
  for (let i = first; i < events.length; i++) {
    if (events[i].id === TV.id && events[i].source === -1) return true
  }
  return false
}

export function signoffPhase(t) {
  if (t < 0 || t >= RESUME_AT) return null
  if (t < STATIC_AT) return 'programme'
  return t < OFF_AT ? 'static' : 'off'
}
