export const disciplines = {
  race: 'Fjellside',
  jump: 'Hoppbakke',
  tur: 'Frikjøring',
  park: 'Triksparken',
  pond: 'Vannsklie',
  krasj: 'Krasj',
}
// Keep the ongoing Fjellside → Vannsklie cycle intact when adding Krasj.
const cycleStart = Date.parse('2026-12-18')
const modes = Object.keys(disciplines)
export function dailyGoal(day) {
  const offset = Math.floor((Date.parse(day) - cycleStart) / 86400000)
  return modes[((offset % modes.length) + modes.length) % modes.length]
}
export function colorsFor(profile) {
  const modes = Object.keys(profile?.best ?? {}).length
  const colors = []
  if (modes >= 1) colors.push(8)
  if (modes >= 3) colors.push(9)
  if (profile?.days >= 3) colors.push(10)
  return colors
}
