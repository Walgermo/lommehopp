// Eight strips of chipped and wind-packed edges, darkest cuts at 0.
// Bake the atlas into the label canvas and instance shapes at construction
// time so even the low graphics tier needs no additional texture or draw.
const strips = [
  '3467752135547396',
  '2248697355101564',
  '7764365225898476',
  '4297431212478532',
  '6678531685433468',
  '3542001347835786',
  '1388896430457288',
  '8634735575320075',
]

export function edgeWear(strip, cell) {
  return Number(strips[strip & 7][cell & 15]) / 9
}
