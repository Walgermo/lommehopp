import * as T from 'three/webgpu'
import { OBJECTS } from './layout.js'

// Original monochrome title graphic. Paint the phosphor lines once.
// The programme stays in Norwegian regardless of the player's UI locale.
function titleCard() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 288
  const ctx = canvas.getContext('2d')
  ctx.scale(0.5, 0.5)
  const paper = ctx.createRadialGradient(512, 260, 10, 512, 260, 580)
  paper.addColorStop(0, '#52555a')
  paper.addColorStop(1, '#101015')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, 1024, 576)
  ctx.fillStyle = ctx.strokeStyle = '#ecebe6'
  ctx.textAlign = 'center'
  ctx.lineWidth = 2
  ctx.strokeRect(36, 32, 952, 512)
  ctx.strokeRect(43, 39, 938, 498)
  ctx.font = 'italic 134px Georgia, serif'
  ctx.fillText('Grevinnen', 512, 215)
  ctx.font = 'italic 70px Georgia, serif'
  ctx.fillText('og', 512, 288)
  ctx.font = 'italic 120px Georgia, serif'
  ctx.fillText('hovmesteren', 512, 422)
  for (const y of [267, 488]) {
    for (const sign of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(512 + sign * 96, y)
      ctx.lineTo(512 + sign * 287, y)
      ctx.stroke()
    }
  }
  // Engraved silver serving dome beneath the title.
  ctx.beginPath()
  ctx.arc(512, 499, 52, Math.PI, 2 * Math.PI)
  ctx.fill()
  ctx.fillRect(445, 503, 134, 5)
  ctx.fillRect(505, 438, 14, 10)
  ctx.fillStyle = '#242529'
  ctx.beginPath()
  ctx.arc(512, 499, 41, Math.PI + 0.17, Math.PI + 1.07)
  ctx.lineWidth = 6
  ctx.strokeStyle = ctx.fillStyle
  ctx.stroke()
  ctx.fillStyle = '#00000030'
  for (let y = 0; y < 576; y += 3) ctx.fillRect(0, y, 1024, 1)
  ctx.resetTransform()
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

export function programmeVideo() {
  const video = document.createElement('video')
  video.playsInline = true
  video.loop = true
  video.muted = true
  video.preload = 'auto'
  video.src = '/hytta/jul.mp4'
  return video
}

// The screen stays in the same draw pipeline before the decoder is ready
// and at oblique angles. Only upload when a new video frame is available.
function broadcast(video, map) {
  const canvas = map.image
  const ctx = canvas.getContext('2d')
  let nextFrame = true,
    pending = false,
    blocked = false
  function decoded() {
    nextFrame = true
    video.requestVideoFrameCallback?.(decoded)
  }
  decoded()
  function play() {
    if (pending || blocked || !video.paused || video.error) return
    pending = true
    video
      .play()
      .catch((error) => {
        if (error.name === 'AbortError') return
        // A browser may allow inline video only if muted.
        if (!video.muted) video.muted = true
        else blocked = true
      })
      .finally(() => {
        pending = false
      })
  }
  let last = -1
  return (visible, time, rate) => {
    if (!visible) {
      if (!video.paused) video.pause()
      last = -1
      return
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const target = time % video.duration
      if (!video.seeking && Math.abs(video.currentTime - target) > 0.18) video.currentTime = target
    }
    // The short macro impact can run below the decoder's minimum rate.
    const playback = Math.max(0.25, rate)
    if (Math.abs(video.playbackRate - playback) > 0.03) video.playbackRate = playback
    play()
    if (video.readyState < 2 || video.seeking) return
    if (video.requestVideoFrameCallback ? !nextFrame : Math.abs(video.currentTime - last) < 1 / 24) return
    nextFrame = false
    last = video.currentTime
    const width = Math.round((canvas.height * video.videoWidth) / video.videoHeight)
    ctx.fillStyle = '#080809'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(video, Math.round((canvas.width - width) / 2), 0, width, canvas.height)
    map.needsUpdate = true
  }
}

export function television({ scene, camera, programme, reduced, tier, mobile }) {
  const tv = OBJECTS.find((o) => o.kind === 'television')
  const lamp = OBJECTS.find((o) => o.kind === 'floorlamp')
  const screen = new T.Mesh(new T.PlaneGeometry(2.682, 1.508), new T.MeshBasicMaterial({ map: titleCard() }))
  screen.name = 'Hytta · TV'
  screen.rotation.y = tv.angle
  screen.position.set(tv.x, tv.y + 1.5, -tv.s)
  screen.translateZ(0.042)
  scene.add(screen)
  // Keep the lights allocated when the set breaks so the shader variants
  // stay warm. Scrubbing back to an intact set restores both independently.
  const tune = broadcast(programme, screen.material.map)
  const frustum = new T.Frustum()
  const clip = new T.Matrix4()
  const face = screen.getWorldDirection(new T.Vector3())
  const eye = new T.Vector3()
  const lighting = tier && !mobile
  const glow = new T.PointLight(0xc6deff, 0, 4.5)
  glow.position.copy(screen.position)
  glow.position.z += 0.68
  const reading = new T.PointLight(0xffb869, 0, 5.6)
  reading.position.set(lamp.x, 1.57, -lamp.s)
  if (lighting) scene.add(glow, reading)
  return (run, time, phase, dt, rate = 1) => {
    screen.visible = !run.broken[tv.id]
    frustum.setFromProjectionMatrix(
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    const watching =
      !document.hidden &&
      (phase === 'run' || phase === 'replay') &&
      screen.visible &&
      eye.subVectors(camera.position, screen.position).dot(face) > 0 &&
      frustum.intersectsObject(screen)
    tune(watching, time, rate)
    const level = reduced ? 1 : 1 + 0.025 * Math.sin(time * 21) + 0.015 * Math.sin(time * 37)
    screen.material.color.setScalar(1.78 * level)
    glow.intensity = screen.visible ? 2.8 * level : 0
    reading.intensity = run.broken[lamp.id] ? 0 : 7.4
  }
}
