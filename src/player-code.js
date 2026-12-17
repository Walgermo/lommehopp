// The original 32-byte player secret or a server-signed email recovery code.
// Only the server can authenticate either format.
export const playerCode = /^(?:[a-f0-9]{64}|lh1\.[A-Za-z0-9_-]{107}\.[a-f0-9]{64})$/
