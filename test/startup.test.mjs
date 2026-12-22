import assert from 'node:assert/strict'
import test from 'node:test'
import { deadline } from '../src/core/deadline.js'
import { webgpuGone } from '../src/gpu/webgl-restart.js'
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

// Texts from Chrome on an iPhone (iOS 27.2.1) after WebKit's GPU process ended.
const ENCODER = 'GPUDevice.createCommandEncoder: Unable to make command encoder.'
const SCOPE = 'popErrorScope failed'

function gpuPage(backend, search = '?bane=2') {
  const { loading, win, fail } = page()
  const went = []
  loading.dataset = {}
  const nodes = { loading, view: { dataset: { rendererBackend: backend } } }
  win.location = { href: 'https://example.test/' + search, replace: (url) => went.push(url) }
  win.document = { getElementById: (id) => nodes[id], createElement: loading.ownerDocument.createElement }
  watchStartup(loading, { slow: 60000, window: win })
  return { loading, win, fail, went }
}
const WEBGL = 'https://example.test/?bane=2&renderer=webgl'

test('the errors of a lost GPU process are told apart from ordinary ones', () => {
  assert.ok(webgpuGone(new Error(ENCODER)))
  assert.ok(webgpuGone(SCOPE))
  for (const other of [new TypeError('x is undefined'), 'Load failed', undefined, null]) assert.ok(!webgpuGone(other))
})

for (const message of [ENCODER, SCOPE])
  test(`a lost GPU process restarts once with WebGL on the first error: ${message}`, () => {
    const { loading, fail, went } = gpuPage('webgpu')
    for (let i = 0; i < 9; i++) fail(message)
    assert.deepEqual(went, [WEBGL])
    assert.doesNotMatch(shown(loading), /Prøv med enklere grafikk/)
  })

test('a rejected promise counts as well', () => {
  const { win, went } = gpuPage('webgpu')
  win.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error(SCOPE) }))
  assert.deepEqual(went, [WEBGL])
})

test('other errors that keep coming on WebGPU restart only at the limit', () => {
  const { fail, went } = gpuPage('webgpu')
  for (let i = 0; i < 4; i++) fail('bad frame')
  assert.deepEqual(went, [])
  fail('bad frame')
  assert.deepEqual(went, [WEBGL])
})

for (const [name, backend, search] of [
  ['on WebGL', 'webgl', '?bane=2'],
  ['before a renderer exists', undefined, '?bane=2'],
  ['when the address already asks for WebGL', 'webgpu', '?renderer=webgl'],
])
  test(`errors ${name} show the help and never restart`, () => {
    const { loading, fail, went } = gpuPage(backend, search)
    for (let i = 0; i < 9; i++) fail(ENCODER)
    assert.deepEqual(went, [])
    assert.match(shown(loading), /Unable to make command encoder/)
  })
