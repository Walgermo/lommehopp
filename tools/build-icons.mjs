// Generate the browser and home-screen icons directly from the game's classic ski jumper.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const mark = (await readFile('public/peak.svg', 'utf8')).match(/<path.*(?=<\/svg>)/s)[0]
function icon(size, radius, width) {
  const x = (size - width) / 2
  const y = (size - (52 * width) / 83) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#102843"/><g transform="translate(${x} ${y}) scale(${width / 83})">${mark}</g></svg>`
}
await writeFile('public/favicon.svg', icon(100, 21, 86) + '\n')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  async function png(size, radius, width) {
    const url = 'data:image/svg+xml,' + encodeURIComponent(icon(size, radius, width))
    const data = await page.evaluate(
      async ({ url, size }) => {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        canvas.getContext('2d').drawImage(image, 0, 0)
        return canvas.toDataURL().split(',')[1]
      },
      { url, size },
    )
    return Buffer.from(data, 'base64')
  }
  const sizes = [16, 32, 48]
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  const sections = [header]
  let offset = header.length
  for (const [i, size] of sizes.entries()) {
    const image = await png(size, size * 0.21, size * 0.88)
    const entry = 6 + i * 16
    header[entry] = header[entry + 1] = size
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += image.length
    sections.push(image)
  }
  await writeFile('public/favicon.ico', Buffer.concat(sections))
  await writeFile('public/apple-touch-icon.png', await png(180, 0, 147))
  for (const size of [192, 512]) {
    await writeFile('public/icon-' + size + '.png', await png(size, 0, size * 0.8))
  }
  await writeFile('public/maskable-512.png', await png(512, 0, 348))
} finally {
  await browser.close()
}
