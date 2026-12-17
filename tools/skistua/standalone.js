import { benchSounds } from './sound.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mountStudio } from '../../src/skistua/app.js'

const $ = (id) => document.getElementById(id)
mountStudio(document, { sounds: benchSounds($('audio')), loadModels })

async function loadModels() {
  const loader = new GLTFLoader()
  return Promise.all(
    JSON.parse($('models').textContent).map(async (b64) => {
      const { scene: o } = await loader.parseAsync(
        Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer,
        '',
      )
      o.traverse((m) => {
        if (m.isMesh) m.material = m.material.clone()
      })
      return o
    }),
  )
}
