// Dimensions in the hill template's coordinates. A venue changes the landing
// hill beneath the flight, never the inrun, launch timing or unit conversion.
export const classic = { id: 'classic', name: 'Hagehoppet', k: 300 }
export const short = { id: 'short', name: 'Blinken', k: 250, slope: 0.39, curve: 0.22, knoll: 65, runout: 60 }
export const ridge = {
  id: 'ridge',
  name: 'Stormegga',
  k: 350,
  slope: 0.5,
  curve: 0.25,
  knoll: 89,
  runout: 57,
}
export const venues = [classic, short, ridge]

// Only the launch page can opt into practice. Server scoring, shared
// challenges, record reviews and every other mode always use the classic.
export function jumpOptions(url) {
  const params = url?.searchParams
  const local = params?.has('hopp') && ['/', '/index.html'].includes(url.pathname) && !params.has('review')
  const hill = (local && venues.find((h) => h.id === params.get('hill'))) || classic
  const cup = !!local && params.get('cup') === '1'
  return { hill, cup, practice: cup || hill !== classic }
}
export const venue = jumpOptions(globalThis.window?.location?.href ? new URL(window.location.href) : null)
