// Bake with the same renderer, lighting and static set as the game. Inject
// readback only into this private dev server, never into the shipped bundle.
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
import { zones } from '../src/krasj/hytta/local-probes.js'
const vite = await createServer({
  server: { host: '127.0.0.1', port: 5190 },
  plugins: [
    {
      name: 'probe-readback',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/krasj/hytta/view.js')) return
        return code.replace("metal && detailEnabled('probes')", 'false').replace(
          '  scene.environment = env.texture',
          `
    for(const [name,x,y,z] of ${JSON.stringify(zones)}){
       const target=pmrem.fromScene(scene,0,.12,65,{size:256,position:new T.Vector3(x,y,z)})
       const {device}=renderer.backend
       const texture=renderer.backend.get(target.texture).texture
       const encoded=[]
       for(let lod=0;lod<=5;lod++){
         const size=256>>lod, stride=Math.max(256,size*8)
         const buffer=device.createBuffer({size:stride*size*6,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
         const encoder=device.createCommandEncoder()
         encoder.copyTextureToBuffer({texture,mipLevel:lod},{buffer,bytesPerRow:stride,rowsPerImage:size},[size,size,6])
         device.queue.submit([encoder.finish()])
         await buffer.mapAsync(GPUMapMode.READ)
         const pixels=new Float16Array(buffer.getMappedRange())
         for(let face=0;face<6;face++){
           const row=new Float16Array(size)
           for(let y=0;y<size;y+=4){
             for(let x=0;x<size;x+=4)for(let c=0;c<4;c++){
               let total=0
               for(let j=0;j<4;j++)for(let i=0;i<4;i++)total+=pixels[((face*size+y+j)*stride/2)+(x+i)*4+c]
               row[x+c]=total/16
             }
             encoded.push(btoa(String.fromCharCode(...new Uint8Array(row.buffer))))
           }
         }
         buffer.unmap()
         buffer.destroy()
       }
       await window.writeProbe(name,target.width,target.height,encoded)
       target.dispose()
    }
    window.probesDone=true
    scene.environment = env.texture`,
        )
      },
    },
  ],
})
await vite.listen()
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--mute-audio'],
})
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log(e.message.slice(0, 200)))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200))
  })
  await page.exposeFunction('writeProbe', async (name, w, h, rows) => {
    const data = Buffer.concat(rows.map((row) => Buffer.from(row, 'base64')))
    console.log(name, w, h, data.length)
    if (
      !zones.some((z) => z[0] === name) ||
      w !== 256 ||
      h !== 256 ||
      data.length !== 262080 ||
      !data.some((v) => v !== 0)
    )
      throw Error('bad capture')
    await writeFile('public/hytta/probe-' + name + '.bin', data)
  })
  await page.goto(vite.resolvedUrls.local[0] + 'hytta.html?grafikk=metal&renderer=webgpu&debug=1&vaer=sol')
  await page.waitForFunction(() => window.probesDone, null, { timeout: 60000 })
} finally {
  await browser.close()
  await vite.close()
}
