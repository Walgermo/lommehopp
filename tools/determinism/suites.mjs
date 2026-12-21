import { readFileSync, readdirSync } from 'node:fs'

// Golden fixtures keyed by mode, in a stable order.
export function loadSuites() {
  const dir = new URL('../../test/golden/', import.meta.url)
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'engine.json')
      .sort()
      .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]),
  )
}
