// Server-only Supabase Realtime transport. The private topic is unique to the
// current lease. No browser subscribes, and no broadcast is persisted.
import { WebSocket } from 'ws'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export function rushChannel(url, secret) {
  const address = new URL('/realtime/v1/websocket?vsn=1.0.0', url)
  if (address.protocol !== 'https:') throw Error('Expected HTTPS for Realtime')
  address.protocol = 'wss:'
  return ({ topic, key }, receive, disconnected) => new Promise((resolve, reject) => {
    // Keep profile tickets and reconnect credentials sealed even if another
    // project app later grants broader Realtime permissions.
    const cipherKey = Buffer.from(key, 'base64url')
    const ws = new WebSocket(address, {
      headers: { apikey: secret },
      perMessageDeflate: false,
      handshakeTimeout: 3500,
      maxPayload: 512 * 1024,
    })
    let seq = 0, joined = false, heartbeat, pending
    const timeout = setTimeout(() => ws.terminate(), 4500)
    function send(event, payload) {
      if (ws.readyState !== WebSocket.OPEN) return
      const ref = String(++seq)
      ws.send(JSON.stringify({ topic: event === 'heartbeat' ? 'phoenix' : 'realtime:' + topic,
        event, payload, ref, join_ref: '1' }))
      return ref
    }
    ws.on('open', () => send('phx_join', {
      config: { private: true, broadcast: { self: false, ack: false }, presence: { enabled: false } },
      ...(secret.startsWith('eyJ') && { access_token: secret }),
    }))
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearInterval(heartbeat)
      clearTimeout(timeout)
      if (joined) disconnected()
      else reject(Error('Room channel unavailable'))
    })
    ws.on('message', raw => {
      let msg
      try { msg = JSON.parse(raw) } catch { return }
      if (msg.event === 'phx_error' || msg.event === 'phx_close' || msg.payload?.status === 'error')
        return ws.terminate()
      if (msg.event === 'phx_reply') {
        if (msg.ref === pending) pending = undefined
        if (msg.ref !== '1' || msg.payload.status !== 'ok' || joined) return
        joined = true
        clearTimeout(timeout)
        heartbeat = setInterval(() => {
          if (pending) ws.terminate()
          else pending = send('heartbeat', {})
        }, 15000).unref()
        resolve({
          close: () => ws.close(),
          publish: function publish(batch) {
            if (ws.bufferedAmount > 512 * 1024) return ws.terminate()
            const body = Buffer.from(JSON.stringify(batch))
            // Leave headroom for the base64 envelope on the receiving socket.
            if (body.length > 350 * 1024) {
              if (batch.length === 1) return ws.terminate()
              const mid = Math.floor(batch.length / 2)
              publish(batch.slice(0, mid))
              return publish(batch.slice(mid))
            }
            const iv = randomBytes(12)
            const cipher = createCipheriv('aes-256-gcm', cipherKey, iv)
            const bytes = Buffer.concat([iv, cipher.update(body), cipher.final(), cipher.getAuthTag()])
            send('broadcast', { type: 'broadcast', event: 'rush', payload: { data: bytes.toString('base64') } })
          },
        })
      } else if (joined && msg.event === 'broadcast' && msg.payload?.event === 'rush') {
        let batch
        try {
          const bytes = Buffer.from(msg.payload.payload.data, 'base64')
          const decipher = createDecipheriv('aes-256-gcm', cipherKey, bytes.subarray(0, 12))
          decipher.setAuthTag(bytes.subarray(-16))
          batch = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]))
        } catch { return }
        receive(batch)
      }
    })
  })
}
