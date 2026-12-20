// One set of surface properties for the articulated and instanced toys.
// Identify the shell by the rigid part, independently of the player's dye.
export function toyFinish(part, { name, roughness, metalness }) {
  if (name === 'Lacquer') return [0.26, 0.26]
  if (name === 'Twin') return [0.29, 0.38]
  if (name === 'Steel') return [0.21, 0.78]
  if (name === 'Aurora') return [0.14, 0.58]
  if (part === 'head' && ['Rubber', 'Ivory', 'Navy', 'Enamel'].includes(name)) return [0.23, 0]
  // "Rubber" is the paint slot for the moulded plastic body. Its satin
  // finish catches a broader highlight than the polished helmet.
  if (name === 'Rubber') return [0.38, 0]
  return [roughness, metalness]
}
