export const disciplines = {
  race: 'Fjellside',
  jump: 'Hoppbakke',
  tur: 'Frikjøring',
  park: 'Triksparken',
  pond: 'Vannsklie',
}
export const dailyGoal = (day) =>
  Object.keys(disciplines)[Math.floor(Date.parse(day) / 86400000) % Object.keys(disciplines).length]
export function colorsFor(profile) {
  const modes = Object.keys(profile?.best ?? {}).length
  const colors = []
  if (modes >= 1) colors.push(8)
  if (modes >= 3) colors.push(9)
  if (profile?.days >= 3) colors.push(10)
  return colors
}
