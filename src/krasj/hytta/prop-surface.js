import * as T from 'three/webgpu'

// The 32 mm repeat has sixteen interlaced wool yarns per axis. Bake
// the crossings once and let mip filtering dissolve them in wide shots.
// RG encode the slopes, B the occluded gaps, A a separate fine grain
// for satin metal and glaze. This replaces the generic wool normal map.
export function tableLinen() {
  const n = 128
  const data = new Uint8ClampedArray(n * n * 4)
  const field = new Float32Array(n * n)
  const { sin, cos, PI } = Math
  const at = (x, y) => (x & (n - 1)) + n * (y & (n - 1))
  let seed = 173
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = at(x, y)
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const fuzz = seed / 4294967296
      const u = (x * PI) / 8 + 0.09 * sin((y * PI) / 16)
      const v = (y * PI) / 8 + 0.07 * sin((x * PI) / 32)
      const warp = cos(u)
      const weft = cos(v)
      const over = warp * weft * 0.3
      field[i] = Math.max(warp * warp + over, weft * weft - over) + 0.16 * fuzz
      data[i * 4 + 3] = fuzz * 255
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = at(x, y)
      data[4 * i] = 128 + 84 * (field[at(x - 1, y)] - field[at(x + 1, y)])
      data[4 * i + 1] = 128 + 84 * (field[at(x, y - 1)] - field[at(x, y + 1)])
      data[4 * i + 2] = 174 * field[i]
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), n, n)
  map.name = 'Hytta · yarn and fine grain'
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = map.needsUpdate = true
  map.anisotropy = 2
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  return map
}

// Return roughness, metalness, grain and strength of the crackling map.
// The food shader distinguishes porous baked dough from piped sugar in
// the same mesh. Leave polished dishes and liquid surfaces smooth.
export function tableFinish(kind, part, mat) {
  if (part === 'saft' || part === 'sjy') return [0.1, 0, 0]
  if (part === 'flag' || part === 'flagg') return [0.67, 0, 0]
  if (kind === 'nisse' && /body|hat|beard/.test(part)) return [0.88, 0, -1]
  if (kind === 'julebrus') {
    if (part === 'label') return [0.52, 0, 0]
    if (part !== 'cap') return [0.12, 0, 0]
  }
  if (kind === 'kule' && part.startsWith('glass')) return [0.14, 0.38, 0]
  if (kind === 'satsuma') return [0.48, 0, 0, 0.65]
  if (/^(tyttebaer|berries|siderett|roedkaal)/.test(part)) return [0.24, 0, 0, 0.23]
  if (kind === 'cheese' && mat === 'Glasur') return [0.44, 0, 0, 0.11]
  if (mat === 'Stekeskorpe') {
    if (/^(cut|svor)/.test(part)) return [0.41, 0, 0, 1]
    if (part.startsWith('julepoelse')) return [0.3, 0, 0, 0.48]
    if (part.startsWith('potet')) return [0.58, 0, 0, 0.56]
    return [0.51, 0, 0, 0.82]
  }
  if (mat === 'Bakst' || mat === 'baked') return [0.68, 0, 0, 0.81]
  if (kind === 'fork' || kind === 'knife') return [0.23, 0.92, 0]
  if (part === 'porcelain' || mat === 'Julestell' || mat === 'glaze') return [0.18, 0, 0]
}
