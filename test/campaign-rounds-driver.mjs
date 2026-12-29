export function drive() {
  const delayed = []
  let prev = false
  return (tick, hud) => {
    if (tick % 12 === 0) {
      const key = ['←', '→', '↑', '↓'].findIndex((a) => hud.includes(a))
      const send = /Lever nå|Hand over|Hent nå|Pick up/.test(hud)
      delayed.push(
        key >= 0 ? { [['left', 'right', 'up', 'down'][key]]: true } : send && !prev ? { action: true } : {},
      )
      prev = send
    }
    const press = delayed.at(-4) ?? {}
    return press.action && tick % 12 ? {} : press
  }
}
