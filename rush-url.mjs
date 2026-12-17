// Only explicitly configured, secure room servers may open the public game.
export function rushOrigin(address) {
  if (!address) return null
  const url = URL.parse(address)
  if (!url || !/^wss:\/\/[^\s\/?#@\\]+\/ws\/rush$/.test(address))
    throw Error('VITE_RUSH_URL must be wss://<host>/ws/rush')
  return url.origin
}
