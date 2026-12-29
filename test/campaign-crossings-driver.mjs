// React to visible cues at 10 Hz without reading the simulation.
export function drive(id, sectionIndex) {
  let input = {}
  return (tick, hud) => {
    if (tick % 12 === 0)
      input = {
        left: hud.startsWith('←'),
        right: hud.startsWith('→'),
        down: hud.includes('↓'),
        up: hud.includes('↑'),
      }
    return input
  }
}
