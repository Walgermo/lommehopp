// One set of surface properties for the articulated and instanced toys.
// Identify the shell by the rigid part, independently of the player's dye.
export function toyFinish(part, { name, roughness, metalness }) {
  if (name === 'Lacquer') return [0.26, 0.26]
  if (name === 'Twin') return [0.29, 0.38]
  // Bare metal has no diffuse light of its own; it only mirrors.
  if (name === 'Steel') return [0.21, 1]
  if (name === 'Aurora') return [0.14, 0.58]
  if (part === 'head' && ['Rubber', 'Ivory', 'Navy', 'Enamel'].includes(name)) return [0.23, 0]
  // "Rubber" is the paint slot for the moulded plastic body. Its satin
  // finish catches a broader highlight than the polished helmet.
  if (name === 'Rubber') return [0.38, 0]
  return [roughness, metalness]
}

// Clear coat of the separately drawn parts: [strength, roughness]. The
// lacquer over the printed deck and the visor are the glossiest pieces.
export function toyCoat({ name }) {
  if (name === 'Lacquer') return [1, 0.05]
  if (name === 'Aurora') return [1, 0.03]
  return [0, 0]
}
