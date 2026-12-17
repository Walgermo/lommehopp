import { chromium } from 'playwright'
import { rolldown } from 'rolldown'
import fs from 'node:fs'
const root = process.cwd() + '/../../'
const project = await rolldown({
  input: 'demo.js',
  resolve: {
    alias: {
      'three/addons': root + 'node_modules/three/examples/jsm',
      three: root + 'node_modules/three/build/three.module.js',
    },
  },
})
const js = (await project.generate({ format: 'iife', minify: true, codeSplitting: false })).output[0].code
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage({ viewport: { width: 1024, height: 700 } })
  p.on('pageerror', console.log)
  p.on('console', (m) => console.log(m.type(), m.text().slice(0, 420)))
  await p.setContent('<style>body{margin:0}</style><canvas id="toy"></canvas>')
  await p.addScriptTag({ content: js })
  await p.evaluate(
    async (args) => await window.renderGear(args),
    ['hopper', 'classic', 'alpine', 'vintage'].map((n) =>
      fs.readFileSync(root + 'public/' + n + '.glb').toString('base64'),
    ),
  )
  for (let i = 0; i < 1; i++) {
    const info = await p.evaluate((i) => window.testRender(i), i)
    console.log(info)
    await p.screenshot({ path: 'gear-' + i + '.jpg', quality: 92 })
  }
} finally {
  await b.close()
}
