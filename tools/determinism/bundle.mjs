// Bundles the golden replay harness into one ES module for Bun and browsers.
// With lower: true the exponent operator is compiled to Math.pow (ES2015
// target), so a swapped-in Math.pow reaches every ** in the simulations.
import { rolldown } from 'rolldown'

export async function bundle({ lower = false } = {}) {
  const build = await rolldown({
    input: new URL('./entry.mjs', import.meta.url).pathname,
    platform: 'browser',
    logLevel: 'silent',
    transform: lower ? { target: 'es2015' } : undefined,
  })
  const { output } = await build.generate({ format: 'esm', codeSplitting: false })
  await build.close()
  return output[0].code
}
