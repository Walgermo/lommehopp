import { createHandler } from '../server.mjs'

// Vercel supplies the client IP at the edge. Local Node serving keeps
// trustProxy off unless it is explicitly enabled by the operator.
export default createHandler({ trustProxy: true, localModes: false })
