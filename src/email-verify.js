import { translatePage, t as tr } from './i18n.js'
import { profileRequest } from './profile-api.js'
import { playerCode } from './player-code.js'
import { storage } from './storage.js'
import { readWardrobe } from './wardrobe.js'
import { newPlayerKey, player } from './ranking.js'

// Keep the address and one-time code inside this dialog. Never persist either value in game storage.
export function confirmEmail(action, details, key = player()) {
  return new Promise((resolve) => {
    const login = action === 'login'
    const dialog = document.createElement('dialog')
    dialog.id = 'emailDialog'
    dialog.setAttribute('aria-labelledby', 'emailTitle')
    dialog.innerHTML = `
      <form>
        <h2 id="emailTitle"></h2>
        <p></p>
        ${
          login
            ? `<div id="loginMethods">
          <button type="button" id="byEmail" aria-pressed="true">E-post</button>
          <button type="button" id="byCode" aria-pressed="false">Spillerkode</button>
        </div>
        <div hidden>
          <label for="profileCode">Hemmelig spillerkode</label>
          <input id="profileCode" type="password" required disabled autocomplete="off"
            autocapitalize="none" maxlength="176" placeholder="Lim inn spillerkode">
        </div>`
            : ''
        }
        <div>
          <label for="playerEmail">E-postadresse</label>
          <input id="playerEmail" type="email" autocomplete="email" autocapitalize="none"
            spellcheck="false" maxlength="254" required autofocus>
        </div>
        <div hidden>
          <label for="emailToken">Engangskode</label>
          <input id="emailToken" type="text" inputmode="numeric" autocomplete="one-time-code"
            pattern="[0-9]{6,10}" maxlength="10" required disabled>
        </div>
        <p role="status" aria-live="polite"></p>
        <button id="emailSubmit">Send kode</button>
        <button type="button" id="emailEdit" hidden>Endre e-postadresse</button>
        <button type="button" id="emailResend" hidden>Send ny kode</button>
        ${login ? '<button type="button" id="newProfile">Opprett profil</button>' : ''}
        <button type="button" id="emailCancel">Avbryt</button>
      </form>`
    translatePage(dialog)
    const get = (selector) => dialog.querySelector(selector)
    const form = get('form'),
      email = get('#playerEmail'),
      code = get('#profileCode'),
      token = get('#emailToken')
    const submit = get('#emailSubmit'),
      edit = get('#emailEdit'),
      resend = get('#emailResend')
    const status = get('[role=status]'),
      cancel = get('#emailCancel')
    const deleting = action === 'delete'
    get('h2').textContent = login ? tr('Logg inn') : deleting ? tr('Bekreft sletting') : tr('Bekreft e-post')
    get('p').textContent = login
      ? tr('Bruk e-postadressen du registrerte deg med.')
      : deleting
        ? tr('Skriv inn e-postadressen til profilen du vil slette.')
        : tr('Vi sender deg en engangskode. E-postadressen vises ikke for andre.')
    let busy = false,
      result,
      timer
    if (login) {
      function method(useCode) {
        if (busy) return
        step(false)
        get('#byEmail').setAttribute('aria-pressed', String(!useCode))
        get('#byCode').setAttribute('aria-pressed', String(useCode))
        email.parentElement.hidden = email.disabled = useCode
        code.parentElement.hidden = code.disabled = !useCode
        get('p').hidden = useCode
        code.value = ''
        submit.textContent = useCode ? tr('Logg inn') : tr('Send kode')
        ;(useCode ? code : email).focus()
      }
      get('#byEmail').onclick = () => {
        if (email.disabled) method(false)
      }
      get('#byCode').onclick = () => {
        if (code.disabled) method(true)
      }
      get('#newProfile').onclick = () => {
        if (busy) return
        result = 'register'
        dialog.close()
      }
    }
    function step(sent) {
      email.readOnly = sent
      edit.hidden = resend.hidden = token.parentElement.hidden = token.disabled = !sent
      token.value = ''
      token.readOnly = false
      submit.textContent = !sent
        ? tr('Send kode')
        : login
          ? tr('Logg inn')
          : deleting
            ? tr('Slett profil')
            : tr('Bekreft e-post')
      status.textContent = !sent
        ? ''
        : login
          ? tr('Hvis du har en profil, får du en kode på e-post. Den er gyldig i 10 minutter.')
          : tr('Koden er gyldig i 10 minutter. Sjekk også søppelpost.')
      ;(sent ? token : email).focus()
    }
    async function run(send) {
      if (busy) return
      const byCode = login && !code.disabled
      const secret = code?.value.trim()
      if (byCode && !playerCode.test(secret)) {
        status.textContent = tr('Sjekk spillerkoden.')
        code.select()
        return
      }
      busy = submit.disabled = edit.disabled = cancel.disabled = true
      if (code) code.readOnly = true
      email.readOnly = token.readOnly = true
      status.textContent = byCode ? tr('Henter profil …') : send ? tr('Sender kode …') : tr('Sjekker koden …')
      try {
        const address = email.value.trim()
        if (byCode) {
          result = { profile: await profileRequest('read', {}, secret), key: secret }
          dialog.close()
        } else if (send) {
          await profileRequest('sendCode', { email: address, purpose: action }, key)
          step(true)
          resend.disabled = true
          clearTimeout(timer)
          timer = setTimeout(() => (resend.disabled = false), 60000)
        } else {
          result = await profileRequest(action, { ...details, email: address, token: token.value }, key)
          dialog.close()
        }
      } catch (error) {
        status.textContent = error.status ? error.message : tr('Ingen kontakt med serveren. Prøv igjen.')
        if (byCode) code.select()
        else if (!send) token.select()
      } finally {
        if (code) code.readOnly = false
        busy = submit.disabled = edit.disabled = cancel.disabled = token.readOnly = false
        email.readOnly = !token.disabled
      }
    }
    form.onsubmit = (event) => {
      event.preventDefault()
      run(token.disabled)
    }
    edit.onclick = () => step(false)
    resend.onclick = () => run(true)
    cancel.onclick = () => dialog.close()
    dialog.oncancel = (event) => {
      if (busy) event.preventDefault()
    }
    dialog.onclose = () => {
      clearTimeout(timer)
      form.reset()
      dialog.remove()
      resolve(result)
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}

// A cancelled attempt must not create a guest key or overwrite local gear.
export async function signIn() {
  const result = await confirmEmail('login', {}, newPlayerKey())
  if (!result || result === 'register') return result
  const old = storage.getItem('lh-player-v1')
  const wardrobe = readWardrobe()
  if (
    old !== result.key &&
    (old || wardrobe.outfit || wardrobe.slots.some(Boolean)) &&
    !confirm(tr('Erstatt lokal spiller og utstyr på denne enheten? Ta vare på den gamle spillerkoden først.'))
  )
    return
  storage.setItem('lh-player-v1', result.key)
  storage.setItem('lh-outfit-dirty', '')
  storage.setItem('lh-sync-error', '')
  return result.profile
}

export async function rushProfile(key) {
  const profile = await profileRequest('read', {}, key)
  return profile.emailVerified ? profile : confirmEmail('verify', { id: profile.id }, key)
}
