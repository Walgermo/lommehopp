import fs from 'node:fs'
import { rolldown } from 'rolldown'
const root = process.cwd() + '/../../'
const read = (x) => fs.readFileSync(x, 'utf8')
const data = (x) => fs.readFileSync(x).toString('base64')
const project = await rolldown({
  input: 'standalone.js',
  resolve: {
    alias: {
      'three/addons': root + 'node_modules/three/examples/jsm',
      three: root + 'node_modules/three/build/three.module.js',
    },
  },
})
const js = (await project.generate({ format: 'iife', minify: true, codeSplitting: false })).output[0].code
let html = read('page.html')
  .replace('@@studio', read('../../src/skistua/studio.html'))
  .replace('@@header', read('header.html'))
  .replace('@@js', () => js.replaceAll('</script', '<\\/script'))
  .replace('@@css', () => read('../../src/skistua/skin.css'))
  .replace('@@dusk', data(root + 'public/music/fjorden-at-dusk.mp3'))
  .replace('@@logo', read(root + 'public/peak.svg'))
  .replaceAll('@@warm', data('../../src/skistua/warm.webp'))
  .replaceAll('@@cool', data('../../src/skistua/cool.webp'))
html = html.replace('@@favicon', data(root + 'public/favicon.svg'))
let licenses =
  'Fjorden at Dusk is supplied for Lommehopp only and excluded from the code license.\n' +
  read(root + 'node_modules/three/LICENSE')
for (const [f, n, w, s] of [
  ['barlow', 'Text', 500, 'normal'],
  ['barlow', 'Text', 700, 'normal'],
  ['barlow-condensed', 'Display', 900, 'italic'],
  ['racing-sans-one', 'Mark', 400, 'normal'],
]) {
  const path = root + 'node_modules/@fontsource/' + f + '/'
  html = html.replace(
    '/*fonts*/',
    '@font-face{font-family:' +
      n +
      ';font-weight:' +
      w +
      ';font-style:' +
      s +
      ';src:url(data:font/woff2;base64,' +
      data(path + 'files/' + f + '-latin-' + w + '-' + s + '.woff2') +
      ') format("woff2")}\n/*fonts*/',
  )
  if (w !== 500) licenses += '\n' + read(path + 'LICENSE')
}
html = html.replace('@@legal', () => licenses.replaceAll('--', '—'))
for (const k of ['hopper', 'classic', 'vintage', 'alpine']) {
  html = html
    .replace('@@' + k + '-glb', data(root + 'public/' + k + '.glb'))
    .replace('@@' + k + '-png', data(root + 'public/models/' + (k === 'hopper' ? 'modern' : k) + '.png'))
}
if (html.includes('@@')) throw Error('token left')
fs.writeFileSync('Skihopperbyggeren.html', html)
console.log('bytes', html.length)
