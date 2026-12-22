import assert from 'node:assert/strict'
import test from 'node:test'
import { deadline } from '../src/core/deadline.js'
import { simpleGraphicsUrl, startupStage, watchStartup } from '../src/startup.js'

const never = new Promise(() => {})

function page() {
  const make = () => ({ textContent: '', children: [], append(...c) { this.children.push(...c) } })
  const loading = Object.assign(make(), { hidden: false, ownerDocument: { createElement: make } })
  const win = Object.assign(new EventTarget(), { location: { href: 'https://example.test/?bane=2' } })
  const fail = (message) => win.dispatchEvent(Object.assign(new Event('error'), { error: new Error(message) }))
  return { loading, win, fail }
}
const shown = (loading) => loading.children.map((c) => c.textContent).join('|')

test('deadline passes results on and rejects work that never settles', async () => {
  assert.equal(await deadline(Promise.resolve(3), 1000, 'x'), 3)
  await assert.rejects(deadline(never, 5, 'WebGPU adapter'), /WebGPU adapter timed out/)
})

test('a start that hangs says where it stopped and offers a way on', async () => {
  const { loading, win } = page()
  startupStage('renderer')
  watchStartup(loading, { slow: 5, window: win })
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.match(shown(loading), /renderer/)
  assert.equal(loading.children.length, 4)
})

test('a start in time shows nothing', async () => {
  const { loading, win, fail } = page()
  watchStartup(loading, { slow: 5, window: win })
  loading.hidden = true
  await new Promise((resolve) => setTimeout(resolve, 30))
  for (let i = 0; i < 9; i++) fail('later')
  assert.equal(loading.children.length, 0)
})

test('frames that keep failing are shown once, a single error is not', () => {
  const { loading, win, fail } = page()
  const watch = watchStartup(loading, { slow: 60000, window: win })
  fail('bad frame')
  assert.equal(loading.children.length, 0)
  for (let i = 0; i < 9; i++) fail('bad frame')
  assert.equal(loading.children.length, 4)
  assert.match(shown(loading), /bad frame/)
  watch.stop()
})

test('simple graphics keep the course', () => {
  const url = new URL(simpleGraphicsUrl('https://example.test/?bane=2&grafikk=ultra'))
  assert.equal(url.searchParams.get('bane'), '2')
  assert.equal(url.searchParams.get('grafikk'), 'ytelse')
  assert.equal(url.searchParams.get('renderer'), 'webgl')
})
