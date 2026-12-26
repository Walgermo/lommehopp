// node tools/sfx/build.mjs [destination.html] [baseline SHA]
// Produce a standalone page. Both versions run the real game modules, with
// local samples, isolated settings, an offline clock and no soundtrack.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { build } from 'vite'

const file = resolve(process.argv[2] || 'artifacts/lommehopp-sfx.html')
const before = process.argv[3] || '66dbdae0f8eac742c4975244931a2e36be2c5b60'
if (!/^[a-f0-9]{7,40}$/.test(before)) throw Error('Expected a git commit')
const read = (path) => readFileSync(path, 'utf8')
async function engine(old) {
  const [{ output }] = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      target: 'es2022',
      lib: { entry: resolve('tools/sfx/scenes.js'), formats: ['iife'], name: 'game' },
    },
    plugins: [
      {
        name: 'isolated-audition',
        enforce: 'pre',
        load(id) {
          const path = relative(process.cwd(), id)
          if (!path.startsWith('src/')) return
          if (path === 'src/storage.js')
            return 'export const storage = {getItem: k => k === "sound" ? "on" : "off", setItem() {}}'
          if (path === 'src/core/assets.js')
            return 'export const assets = {audio: async key => recordings[key]}'
          if (path === 'src/music.js')
            return 'export const scoreBus=()=>{}, duckScore=scoreBus, muteScore=scoreBus, music=false, toggleMusic=scoreBus, pauseMusic=scoreBus, setLobby=scoreBus, menuMix=scoreBus'
          if (path.endsWith('/music.js')) return 'export const music=()=>()=>{}, parkMusic=music'
          if (old && path === 'src/menu-sound.js') return 'export const menuCue = () => {}'
          const code = old
            ? execFileSync('git', ['show', before + ':' + path], { encoding: 'utf8' })
            : read(path)
          if (path === 'src/audio.js') {
            const missing = old
              ? '\nexport function moveAward(){} export function gateStep(){} export function takeoffInput(){}'
              : ''
            return code + '\nexport { ski as labSki }' + missing
          }
          return code
        },
      },
    ],
  })
  return `function (ctx, recordings, seed) {
    const document = new EventTarget(), location = {protocol:'https:'}
    const AudioContext = function () { return ctx }
    const Math = Object.create(globalThis.Math)
    Math.random = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296
    ${output[0].code}
    return game
  }`
}

const data = {}
for (const path of ['/voss.mp3', '/fall/contacts.mp3', '/fall/plunge.mp3', '/fall/splash.mp3'])
  data[path] = readFileSync('public' + path).toString('base64')
const code = `const versions = [${await engine(true)}, ${await engine(false)}]
const samples = ${JSON.stringify(data)}
${read('tools/sfx/player.js')}`
const credits = read('public/NOTICE.txt').split('Alpine_ski_POV')[1].split('Music —')[0]
const fonts = [
  ['barlow', 'Barlow', 500],
  ['barlow', 'Barlow', 600],
  ['racing-sans-one', 'Racing', 400],
]
const css = fonts
  .map(([name, family, weight]) => {
    const bytes = readFileSync(
      'node_modules/@fontsource/' + name + '/files/' + name + '-latin-' + weight + '-normal.woff2',
    )
    return (
      '@font-face{font-family:' +
      family +
      ';font-weight:' +
      weight +
      ';src:url(data:font/woff2;base64,' +
      bytes.toString('base64') +
      ')}'
    )
  })
  .join('')
const licenses = ['barlow', 'racing-sans-one']
  .map((font) => read('node_modules/@fontsource/' + font + '/LICENSE'))
  .join('\n')
const html = read('tools/sfx/index.html')
  .replace('/* fonts */', css)
  .replace('BASELINE', before.slice(0, 7))
  .replace('<!-- credits -->', () => 'Alpine_ski_POV' + credits + read('LICENSE') + licenses)
  .replace('<!-- code -->', () => '<script>' + code.replaceAll('</script', '<\\/script') + '</script>')
mkdirSync(dirname(file), { recursive: true })
writeFileSync(file, html)
console.log(file)
