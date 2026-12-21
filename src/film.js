import * as sound from './audio.js'
import { collision } from './fall.js'
import { skateTime, slideAt } from './finish.js'
import { clamp } from './physics.js'

function capture(canvas, done) {
  let stream, mix
  function close() {
    mix?.close()
    stream?.getTracks().forEach((t) => t.stop())
  }
  try {
    stream = canvas.captureStream(30)
    mix = sound.recordMix()
    if (mix) stream.addTrack(mix.track)
    const types = [
      'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ]
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t))
    const chunks = []
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6500000 })
    let save = false
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    rec.onstop = () => {
      close()
      if (save) done(chunks.length ? new Blob(chunks, { type: chunks[0].type.split(';')[0] }) : null)
    }
    rec.start()
    return (keep) => {
      save = keep
      if (rec.state !== 'inactive') rec.stop()
      else if (save) done(null)
    }
  } catch {
    close()
    return (keep) => {
      if (keep) done(null)
    }
  }
}
function titles(ctx, cut, progress, finish, caption, score) {
  const { width: w, height: h } = ctx.canvas
  const unit = Math.min(w, h) / 560
  const margin = unit * 29
  ctx.save()
  const fade = ctx.createLinearGradient(0, h * 0.68, 0, h)
  fade.addColorStop(0, '#06193200')
  fade.addColorStop(1, '#031f40d4')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, w, h)
  ctx.shadowColor = '#102d52'
  ctx.shadowBlur = 6 * unit
  ctx.fillStyle = '#fff'
  ctx.font = 'italic 800 ' + Math.round(24 * unit) + 'px "Barlow Condensed", sans-serif'
  ctx.fillText('LOMMEHOPP', margin, margin + 16 * unit)
  ctx.font = '700 ' + Math.round(14 * unit) + 'px Barlow,sans-serif'
  ctx.fillText(caption.toLocaleUpperCase('nb'), margin, h - 69 * unit)
  ctx.font = 'italic 800 ' + Math.round((finish ? 46 : 35) * unit) + 'px "Barlow Condensed",sans-serif'
  ctx.fillText((finish ? score : cut.title).toLocaleUpperCase('nb'), margin, h - margin)
  ctx.fillStyle = '#ff422a'
  ctx.fillRect(0, h - unit * 4, w * progress, 4 * unit)
  ctx.restore()
}
export function playFilm({ scene, frames, cuts, mountain, canvas, caption, score, done }) {
  const src = scene.renderer.domElement
  const scale = Math.min(1280 / Math.max(src.width, src.height), 720 / Math.min(src.width, src.height))
  canvas.width = 2 * Math.round((src.width * scale) / 2)
  canvas.height = 2 * Math.round((src.height * scale) / 2)
  const ctx = canvas.getContext('2d', { alpha: false })
  const duration = cuts.reduce((s, c) => s + c.seconds + c.post, 0)
  sound.unlock()
  const stop = capture(canvas, done)
  let index = 0,
    lastIndex = -1,
    prior = -1,
    at = 0,
    elapsed = 0,
    lastTime = 0,
    raf,
    lastHit = -1
  function close(save) {
    cancelAnimationFrame(raf)
    sound.hush()
    sound.ambience()
    stop(save)
  }
  function render(now) {
    const dt = lastTime ? Math.min(0.12, (now - lastTime) * 0.001) : 0
    lastTime = now
    elapsed += dt
    at += dt
    let cut = cuts[index]
    if (at >= cut.seconds + cut.post) {
      at -= cut.seconds + cut.post
      if (++index === cuts.length) {
        close(true)
        return
      }
      cut = cuts[index]
    }
    const post = Math.max(0, at - cut.seconds)
    const i = Math.round(cut.from + (cut.to - cut.from) * clamp(at / cut.seconds))
    const r = frames[i]
    mountain?.focus?.(r.x, r.s)
    if (index !== lastIndex) {
      prior = i - 1
      lastIndex = index
    }
    for (let k = prior + 1; k <= i; k++) {
      const f = frames[k]
      if (f.took && frames[k - 1] && !frames[k - 1].took) sound.releaseSki(f)
      if (f.status === 'crash') sound.hit(f, collision(f, mountain))
      else if (!f.air && frames[k - 1]?.air > 0) sound.land(f, true)
      for (const b of f.brushes) if (b.tick === f.tick) sound.branch(b)
    }
    prior = i
    const state = scene.frame(r, post ? 'coast' : 'run', elapsed)
    state.post = post
    state.replay = true
    state.frames = frames
    state.shot = cut.shot
    const snowMix = scene.draw(state)
    sound.avalanche(snowMix, cut.shot !== 'drone')
    if (!post) sound.ambience(r, cut.shot !== 'drone', mountain)
    else {
      const f =
        r.status === 'finished' && !r.jump && !mountain?.endless ? slideAt(r, skateTime(post), mountain) : r
      sound.coast(f, scene.fall, post)
      if (scene.fall && scene.impact > 1.25 && post - lastHit > 0.19) {
        sound.thump(scene.impact, scene.fall, scene.impactPoint)
        lastHit = post
      }
    }
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
    titles(ctx, cut, clamp(elapsed / duration), duration - elapsed < 1.24, caption, score)
    raf = requestAnimationFrame(render)
  }
  raf = requestAnimationFrame(render)
  return () => close(false)
}
