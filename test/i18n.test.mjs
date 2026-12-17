import assert from 'node:assert/strict'
import test from 'node:test'
import { gameLanguage, t } from '../src/i18n.js'

test('Norwegian language codes including Nynorsk keep Norwegian', () => {
  for (const language of ['nb', 'no', 'nn', 'NO-no', 'nb-NO', 'nn-NO', 'nb-SJ']) {
    assert.equal(gameLanguage(language), 'nb')
  }
})

test('English is the fallback, even for foreign languages with a Norwegian region', () => {
  for (const language of ['en', 'sv-SE', 'de-NO', 'non', 'es', '', null, undefined]) {
    assert.equal(gameLanguage(language), 'en')
  }
})

test('player text is inserted as a value, never reinterpreted as a template', () => {
  assert.equal(t('{1} · {0}', 0, 'Navn {0}'), 'Navn {0} · 0')
})
