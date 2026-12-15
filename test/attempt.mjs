// Pass through the same two HTTP requests as a browser, with a simulated game clock.
export function gameClock() {
  let time = Date.now()
  return () => (time += 60000)
}
export async function gameFetch(input, options) {
  const url = new URL(input)
  if (options?.method !== 'POST' || url.pathname !== '/api/scores' || !options.headers)
    return fetch(input, options)
  const { name, start, model } = JSON.parse(options.body)
  url.pathname = '/api/ticket'
  url.searchParams.delete('scoring')
  const headers = { ...options.headers, Authorization: 'Bearer ' + 'a'.repeat(64) }
  const result = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ name, start, model }) })
  if (!result.ok) return result
  headers['X-Run-Ticket'] = (await result.json()).ticket
  return fetch(input, { ...options, headers })
}
