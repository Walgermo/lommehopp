// React to the same prompts as a player. Sample every tenth of a second,
// holding a direction between samples and pressing jump once per prompt.
export function drive(id, sectionIndex) {
  let left, right, down, jump
  return (tick, hud) => {
    let action = false
    if (tick % 12 === 0 || left === undefined) {
      left = hud.includes('←')
      right = hud.includes('→')
      down = hud.includes('↓')
      action = !jump && hud.includes('↑')
      jump = hud.includes('↑')
    }
    return { left, right, down, action }
  }
}
