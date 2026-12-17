import { t } from '../i18n.js'
import { finishClock } from './spectator.js'
import { blendContact, sampleFinish } from './joints.js'
// Keep just enough history to find the beginning of a two-second tumble,
// even when the new high score arrives on the final tick of the fall.
export function createHighlights() {
  let recent = [],
    best,
    pass,
    finish,
    recording

  function record(state) {
    if (state.phase !== 'race' && state.phase !== 'results') return
    let prev = recent.at(-1)
    if (prev && (state.round !== prev.round || state.seed !== prev.seed)) {
      recent = []
      prev = best = pass = finish = undefined
    }
    if (!state.riders.length || (prev && state.time <= prev.time)) return

    // Snapshots belong to the server. Never retain the client's predicted poses.
    const sample = {
      ...state,
      riders: state.riders.map((r) => ({ ...r, stats: { ...r.stats } })),
      slides: state.slides.map((s) => ({ ...s })),
    }
    recent.push(sample)
    while (recent.length > 2 && recent[1].time < state.time - 3.4) recent.shift()
    for (const clip of [best, pass, finish]) {
      if (clip && clip.frames.at(-1).time < clip.start + clip.duration * clip.rate) clip.frames.push(sample)
    }
    if (!prev) return

    function cut(r, kind, title, start, rate = 1) {
      return {
        kind,
        title,
        focusId: r.id,
        start: Math.max(recent[0].time, start),
        duration: 3.5,
        rate,
        frames: recent.slice(),
      }
    }
    for (const r of sample.riders) {
      const before = prev.riders.find((p) => p.id === r.id)
      if (before && r.stats.fall > Math.max(before.stats.fall, best?.score ?? 0)) {
        const onset = sample.time - (2 - r.fall)
        best = cut(r, 'fall', t('Villeste fall · ') + r.name, onset - 1)
        best.score = r.stats.fall
      }
      // Only film a close, clean change of order. A respawn, dropped
      // connection or an already finished rival is not an overtake.
      if (sample.time - prev.time > 0.25 || !running(before) || !running(r) || r.s < 15) continue
      for (const other of sample.riders) {
        if (r === other || r.s < other.s || !running(other)) continue
        const speed = r.v - other.v
        const dx = Math.abs(r.x - other.x)
        if (speed < 1 || dx < 1 || dx > 4 || Math.abs(r.y - other.y) > 1.35) continue
        const ahead = prev.riders.find((p) => p.id === other.id)
        if (!running(ahead) || before.s >= ahead.s) continue
        const score = speed / dx
        if (pass && score <= pass.score) continue
        pass = cut(r, 'pass', t('Forbikjøring · ') + r.name, sample.time - 2)
        pass.score = score
        pass.passedId = other.id
      }
    }
    const winner = finish ? null : finishers(sample)[0]
    if (winner && winner.finish >= recent[0].time * 1000) {
      finish = cut(winner, 'finish', t('Først i fjorden · ') + winner.name, winner.finish / 1000 - 1.6)
    }
  }

  function pick(state) {
    record(state)
    const clips = best ? [best] : []
    if (pass) clips.push(pass)
    if (finish) {
      const [a, b] = finishers(state)
      const marginMs = b && b.finish - a.finish
      if (marginMs <= 600) {
        const title =
          marginMs === 0
            ? t('Delt førsteplass')
            : t('Målfoto · ') + (marginMs < 1 ? t('under 1') : Math.round(marginMs)) + ' ms'
        // Slow the final approach and both splashes on the same clock used by exports.
        clips.unshift({
          ...finish,
          title,
          marginMs,
          rivalId: b.id,
          contact: a.finish / 1000,
          secondContact: b.finish / 1000,
          start: Math.max(finish.start, a.finish / 1000 - 1.1),
          duration: 4,
          rate: 0.5,
        })
      } else clips.push(finish)
    }
    return clips
  }

  async function save(canvas, draw, clip, available = () => true) {
    if (recording) throw new Error(t('Et klipp lagres allerede.'))
    recording = new AbortController()
    try {
      return await capture(canvas, draw, clip, recording.signal, available)
    } finally {
      recording = null
    }
  }

  function dispose() {
    recording?.abort()
    recent = []
    best = pass = finish = undefined
  }

  return { record, pick, frame, save, dispose }
}

function running(r) {
  return r && !r.fall && !r.dnf && r.finish == null
}

// One timeline for the in-game replay and the exported video.
export function withReel(clips) {
  if (clips.length < 2) return clips
  const parts = [...clips].sort((a, b) => a.start - b.start)
  const duration = parts.reduce((sum, clip) => sum + clip.duration, 0)
  return [{ kind: 'reel', title: t('Høydepunkter'), parts, duration }, ...clips]
}

export function shotAt(clip, elapsed) {
  if (clip.parts) {
    for (const part of clip.parts) {
      if (elapsed < part.duration || part === clip.parts.at(-1)) {
        clip = part
        break
      }
      elapsed -= part.duration
    }
  }
  const sample = frame(clip, elapsed)
  if (clip.passedId) sample.coverage = { angle: 'drone', partner: clip.passedId }
  return { clip, frame: sample }
}

function finishers(state) {
  return state.riders.filter((r) => r.finish != null).sort((a, b) => a.finish - b.finish)
}

function frame(clip, elapsed) {
  const time = finishClock(clip, elapsed)
  const i = clip.frames.findLastIndex((s) => s.time <= time)
  const a = clip.frames[i],
    b = clip.frames[i + 1]
  // The server can end the heat at the instant of water contact. Let the
  // splash and wake finish animating on the replay clock.
  if (!b) return { ...a, time }
  const u = (time - a.time) / (b.time - a.time)
  const riders = a.riders.map((r) => {
    const next = b.riders.find((n) => n.id === r.id)
    if (next?.finish != null && r.finish == null) return sampleFinish(r, next, a.time, time)
    if (!next || (r.fall && !next.fall && next.finish == null)) return r
    const out = { ...r }
    for (const k of ['x', 'y', 's', 'v', 'vx', 'vy', 'lean', 'tilt', 'air']) out[k] += (next[k] - r[k]) * u
    blendContact(out, r, next, u)
    if (r.fall && next.fall) {
      out.fall += (next.fall - r.fall) * u
      out.spin += (next.spin - r.spin) * u
    }
    return out
  })
  return { ...a, riders, time }
}

async function capture(source, draw, clip, signal, available) {
  if (!window.MediaRecorder || !source.captureStream) throw new Error(t('Nettleseren støtter ikke filmopptak.'))
  const canvas = document.createElement('canvas')
  const scale = Math.min(
    1,
    1280 / Math.max(source.width, source.height),
    720 / Math.min(source.width, source.height),
  )
  canvas.width = 2 * Math.round((source.width * scale) / 2)
  canvas.height = 2 * Math.round((source.height * scale) / 2)
  const ctx = canvas.getContext('2d', { alpha: false })
  // drawImage reads raw pixels. Only the lightweight graphics tier
  // applies its grade in CSS. Keep captions outside the filter.
  const filter = getComputedStyle(source).filter
  const stream = canvas.captureStream(30)
  const chunks = []
  let raf, rec, listen
  try {
    const mimeType = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm'].find((t) =>
      MediaRecorder.isTypeSupported(t),
    )
    rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5500000 })
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onerror = (e) => reject(e.error || new Error(t('Kunne ikke lage film.')))
      rec.onstop = resolve
      let start = performance.now(), paused
      // Yield the only WebGL view for live play, even if a private room
      // launches an immediate rematch. Don't count that wait in the film.
      function sync() {
        if (rec.state === 'inactive') return
        if (!available() || document.hidden) {
          if (paused == null) {
            paused = performance.now()
            rec.pause()
          }
        } else if (paused != null) {
          start += performance.now() - paused
          paused = undefined
          rec.resume()
        }
      }
      listen = sync
      document.addEventListener('visibilitychange', listen)
      function render() {
        try {
          sync()
          if (paused != null) {
            raf = requestAnimationFrame(render)
            return
          }
          const at = (performance.now() - start) / 1000
          const shot = shotAt(clip, at)
          draw(shot.frame, shot.clip)
          ctx.save()
          ctx.filter = filter
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
          ctx.restore()
          ctx.save()
          const px = Math.round(Math.min(canvas.width, canvas.height) / 23)
          ctx.font = 'italic 900 ' + px + 'px "Barlow Condensed", sans-serif'
          ctx.shadowColor = '#0e2442'
          ctx.shadowBlur = px * 0.35
          ctx.fillStyle = '#fff'
          ctx.fillText(
            'FJORDRUSH  /  ' + shot.clip.title.toUpperCase(),
            px,
            canvas.height - px,
            canvas.width - 2 * px,
          )
          ctx.restore()
          if (at >= clip.duration) rec.stop()
          else raf = requestAnimationFrame(render)
        } catch (e) {
          reject(e)
        }
      }
      rec.start()
      render()
    })
  } finally {
    document.removeEventListener('visibilitychange', listen)
    cancelAnimationFrame(raf)
    if (rec?.state === 'recording') rec.stop()
    stream.getTracks().forEach((t) => t.stop())
  }
  if (!chunks.length) throw new Error(t('Tomt opptak. Prøv igjen.'))
  const type = chunks[0].type.split(';')[0]
  return new File(chunks, 'Fjordrush-' + clip.kind + (type === 'video/mp4' ? '.mp4' : '.webm'), { type })
}
