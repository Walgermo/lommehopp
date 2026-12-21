// ?review=<id>: load a stored run and play it back as a film.

import { t as tr } from '../i18n.js'
import { recordSnowFrame } from '../edge-spray.js'
import { models } from '../models.js'
import { DT, SECOND } from '../physics.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { params, jump, free, endless, seed, version, createRun, step } from './discipline.js'
import { game } from './context.js'
import { drop } from './run.js'

// Moderators view the same 120 Hz reconstruction with the normal replay camera.
// Never submit, claim a name or overwrite a local best while reviewing a run.
export async function review() {
  const kind = params.get('board')
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'replay', kind, id: params.get('review') }),
  })
  const record = await response.json()
  if (!response.ok) throw Error(record.error)
  if (
    session.mode !== 'ready' ||
    record.version !== version ||
    record.sport !== (endless ? 'tur' : free ? 'fri' : jump ? 'jump' : 'race') ||
    (free && record.seed !== seed)
  )
    throw Error(tr('Reprisen passer ikke til denne bakken.'))
  game.place(record.start)
  game.select({ model: record.model, color: models[record.model][2] })
  session.inputs = record.inputs
  const run = createRun(session.start)
  let cursor = 0,
    control = 0
  session.frames = []
  for (let tick = 0; tick < record.ticks; tick++) {
    if (run.status !== 'running') throw Error(tr('Spillversjonen er endret.'))
    if (session.inputs[cursor]?.[0] === tick) control = session.inputs[cursor++][1]
    step(run, control)
    if (control >= 11) control -= 16
    if (control === 2) control = 0
    session.frames.push(recordSnowFrame(run, session.frames.at(-1), tick * DT * SECOND * 2))
  }
  if (endless && run.status === 'running')
    Object.assign(session.frames.at(-1), { status: 'finished', manual: true })
  if (session.frames.at(-1).status === 'running') throw Error(tr('Spillversjonen er endret.'))
  $('message').textContent = tr('Kontroll av ') + record.name
  if (kind === 'fall') session.fallDetails = record.details
  drop(true)
}

export function bindReview() {
  if (params.has('review')) review().catch((error) => alert(error.message))
}
