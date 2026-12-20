import { language, decimal } from './i18n.js'
import { crossing, passed, rock } from './fjell-lines.js'

const text = (nb, en) => (language === 'nb' ? nb : en)
const cm = (units) => (units * 8).toFixed(1).replace('.', decimal) + ' cm'

// Freeze both skis at the bar, even when one rider reaches it much earlier.
// Side-by-side height above the local snow line (the medal's actual test).
export function crossingReview(panel, frames, inputs, rival, retry) {
  const point = crossing(frames, rock.s)
  if (!point || passed(rock, point)) return
  const box = document.createElement('div')
  box.className = 'fjell-rock'
  const tap = inputs.findLast(
    ([tick, input]) => input >= 11 && frames[tick]?.s >= 190 && frames[tick].s < rock.s,
  )
  const delta = tap && rival ? frames[tap[0] - 1].s - rival.launch : null
  const lateral = Math.abs(point.x - rock.x) - rock.radius
  const message = document.createElement('b')
  if (lateral > 0)
    message.textContent =
      cm(lateral) +
      (point.x < rock.x
        ? text(' for langt til venstre', ' too far left')
        : text(' for langt til høyre', ' too far right'))
  else if (!tap) message.textContent = text('Trykk Hopp på grønt', 'Tap Jump on green')
  else if (delta != null && Math.abs(delta) >= 0.01)
    message.textContent =
      cm(Math.abs(delta)) +
      (delta < 0
        ? text(' tidligere enn rivalen', ' earlier than the rival')
        : text(' senere enn rivalen', ' later than the rival'))
  else message.textContent = text('Hold skien rett i svevet', 'Stay level in the air')
  box.append(message)
  if (rival?.cross) {
    const canvas = document.createElement('canvas')
    canvas.width = 720
    canvas.height = 166
    const ctx = canvas.getContext('2d')
    const y = (air) => 150 - (102 * air) / Math.max(3, point.air, rival.cross.air)
    const bar = y(rock.height)
    ctx.fillStyle = '#c3ddf1'
    ctx.fillRect(0, 150, 720, 16)
    ctx.fillStyle = '#a74114'
    ctx.fillRect(0, bar - 2, 720, 4)
    ctx.font = '700 26px Barlow, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(cm(rock.height), 360, bar - 10)
    const ski = (x, air, title, color) => {
      const h = y(air)
      ctx.fillStyle = ctx.strokeStyle = color
      ctx.fillText(title + ' · ' + cm(air), x, h - 23)
      ctx.beginPath()
      ctx.moveTo(x - 97, h - 4)
      ctx.lineTo(x + 72, h - 4)
      ctx.quadraticCurveTo(x + 101, h - 4, x + 105, h - 20)
      ctx.lineWidth = 8
      ctx.stroke()
    }
    ski(145, point.air, text('Du', 'You'), '#b62215')
    ski(575, rival.cross.air, 'Rival', '#0065a0')
    canvas.setAttribute('role', 'img')
    canvas.ariaLabel =
      text('Høyde', 'Height') +
      ' ' +
      cm(point.air) +
      ' / ' +
      cm(rock.height) +
      ' · Rival ' +
      cm(rival.cross.air)
    box.append(canvas)
  }
  const button = document.createElement('button')
  button.id = 'fjell-retry'
  button.textContent = text('Øv fra tilløpet', 'Practice from approach')
  button.onclick = retry
  box.append(button)
  panel.append(box)
}
