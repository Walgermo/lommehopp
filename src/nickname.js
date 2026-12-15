// Keep saved names, form input and leaderboard validation in sync.
export function nickname(input) {
  const name = typeof input === 'string' ? input.normalize('NFC').trim().replace(/ +/g, ' ') : ''
  return /^[\p{L}\p{N} ._-]{1,16}$/u.test(name) && /[\p{L}\p{N}]/u.test(name) ? name : ''
}
