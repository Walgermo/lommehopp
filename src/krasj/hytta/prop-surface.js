// Return roughness, metalness (negative for ceramic glaze), grain and strength of the crackling map.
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
  // Glasur is also used for icing, cheese and a painted cupboard.
  // Restrict crackle to the ceramic parts, keeping the original gloss.
  if (kind === 'plates' || kind === 'vase' || mat === 'Glazed stoneware') return [0.23, -1, 0]
  if (part === 'porcelain' || mat === 'Julestell' || mat === 'glaze' || kind === 'cupstack')
    return [0.18, -1, 0]
}
