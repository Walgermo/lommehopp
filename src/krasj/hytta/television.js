import { TV as tv, RUG_START, STATIC_AT, OFF_AT } from './signoff.js'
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
  // The set only plays once the lodge is open: buffer it after the loading
  // state (main.js) instead of competing with the cabin's models.
  video.preload = 'none'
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

// One small phosphor buffer, allocated only when the set actually gets hit.
// Scan-line noise rolls up the picture before the vertical deflection fails.
function interference(map, reduced) {
  const ctx = map.image.getContext('2d')
  const { width, height } = map.image
  const snow = ctx.createImageData(width, height)
  const pixels = new Uint32Array(snow.data.buffer)
  let last = -1
  return (t) => {
    const frame = Math.floor((t - STATIC_AT) * (reduced ? 6 : 30))
    if (frame === last) return
    last = frame
    if (t < OFF_AT) {
      let seed = frame + 1
      for (let y = 0, i = 0; y < height; y++) {
        const band = (y + frame * 17) % height < 24 ? 0.46 : 1
        const gain = band * (y % 2 ? 0.8 : 1)
        for (let x = 0; x < width; x++, i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
          const grey = Math.floor((seed >>> 24) * gain)
          pixels[i] = 0xff000000 | (grey * 0x010101)
        }
      }
      ctx.putImageData(snow, 0, 0)
    } else {
      const age = t - OFF_AT
      ctx.fillStyle = '#030406'
      ctx.fillRect(0, 0, width, height)
      if (!reduced && age < 0.28) {
        const w = 4 + (width - 4) * (1 - T.MathUtils.smoothstep(age, 0.08, 0.21))
        const h = 3 + height * 0.12 * (1 - T.MathUtils.smoothstep(age, 0, 0.086))
        ctx.save()
        ctx.shadowBlur = 19
        ctx.shadowColor = '#79cbff'
        ctx.fillStyle = '#e1f6ff'
        ctx.fillRect((width - w) / 2, (height - h) / 2, w, h)
        ctx.restore()
      }
    }
    map.needsUpdate = true
  }
}

export function television({ scene, camera, programme, reduced, tier, mobile }) {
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
  let snow
  function closeup(t) {
    // Push along the screen normal and preserve the room around the cabinet.
    const push = reduced ? 1 : T.MathUtils.smootherstep(t, 0, 0.52)
    const halfHeight = Math.max(0.84, 1.38 / camera.aspect)
    const distance = halfHeight * (2.45 - 0.54 * push)
    camera.position.copy(screen.position).addScaledVector(face, distance)
    camera.near = Math.min(distance * 0.72, 1.36)
    camera.fov = 55
    camera.lookAt(screen.position)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function update(run, time, phase, dt, rate = 1, cut = -1) {
    // A projectile can cross the glass on the last intact tick. Keep the
    // picture clear during the insert only, without cutting through the floor.
    screen.renderOrder = cut >= 0 ? 1000 : 0
    screen.material.depthTest = cut < 0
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
    if (cut >= STATIC_AT) {
      tune(false)
      snow ??= interference(screen.material.map, reduced)
      snow(cut)
    } else if (cut >= 0) tune(watching, RUG_START + cut, 1)
    else tune(watching, time, rate)
    const level = reduced ? 1 : 1 + 0.025 * Math.sin(time * 21) + 0.015 * Math.sin(time * 37)
    screen.material.color.setScalar(1.78 * level)
    glow.intensity = screen.visible && cut < OFF_AT ? 2.8 * level : 0
    reading.intensity = run.broken[lamp.id] ? 0 : 7.4
  }
  return { update, closeup, screen: screen.position }
}
