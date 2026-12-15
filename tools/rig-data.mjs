// Export only the rest transforms needed to replay the same fall without WebGL.
import { readFileSync, writeFileSync } from 'node:fs'
const data = {}
for (const model of ['hopper', 'vintage', 'alpine', 'classic', 'retro']) {
  const glb = readFileSync(new URL('../public/' + model + '.glb', import.meta.url))
  const scene = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  data[model] = scene.scenes[0].nodes.map((i) => {
    const { name, translation, rotation, scale, matrix } = scene.nodes[i]
    if (scale || matrix) throw Error('Unexpected scale or matrix on ' + name)
    return [name, translation, rotation]
  })
}
writeFileSync(new URL('../rig-data.json', import.meta.url), JSON.stringify(data) + '\n')
