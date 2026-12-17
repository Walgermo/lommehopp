import { translatePage, t as tr } from './i18n.js'
import { profileRequest } from './profile-api.js'
import { player } from './ranking.js'

// Keep the address and one-time code inside this dialog. Only the public game profile leaves it.
export function confirmEmail(action, details, key = player()) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.id = 'emailDialog'
    dialog.setAttribute('aria-labelledby', 'emailTitle')
    dialog.innerHTML = `
      <form>
        <h2 id="emailTitle"></h2>
        <p></p>
        <label for="playerEmail">E-postadresse</label>
        <input id="playerEmail" type="email" autocomplete="email" autocapitalize="none"
          spellcheck="false" maxlength="254" required autofocus>
        <div hidden>
          <label for="emailToken">Engangskode</label>
          <input id="emailToken" type="text" inputmode="numeric" autocomplete="one-time-code"
            pattern="[0-9]{6,10}" maxlength="10" required disabled>
        </div>
        <p role="status" aria-live="polite"></p>
        <button id="emailSubmit">Send kode</button>
        <button type="button" id="emailEdit" hidden>Endre e-postadresse</button>
        <button type="button" id="emailResend" hidden>Send ny kode</button>
        <button type="button" id="emailCancel">Avbryt</button>
      </form>`
    translatePage(dialog)
    const get = (selector) => dialog.querySelector(selector)
    const form = get('form'),
      email = get('input'),
      token = get('#emailToken')
    const submit = get('#emailSubmit'),
      edit = get('#emailEdit'),
      resend = get('#emailResend')
    const status = get('[role=status]'),
      cancel = get('#emailCancel')
    const deleting = action === 'delete'
    get('h2').textContent = deleting ? tr('Bekreft sletting') : tr('Bekreft e-post')
    get('p').textContent = deleting
      ? tr('Skriv inn e-postadressen til profilen du vil slette.')
      : tr('Vi sender deg en engangskode. E-postadressen vises ikke for andre.')
    let busy = false,
      result,
      timer
    function step(sent) {
      email.readOnly = sent
      edit.hidden = resend.hidden = token.parentElement.hidden = token.disabled = !sent
      token.value = ''
      token.readOnly = false
      submit.textContent = !sent ? tr('Send kode') : deleting ? tr('Slett profil') : tr('Bekreft e-post')
      status.textContent = sent ? tr('Koden er gyldig i 10 minutter. Sjekk også søppelpost.') : ''
      ;(sent ? token : email).focus()
    }
    async function run(send) {
      if (busy) return
      busy = submit.disabled = edit.disabled = cancel.disabled = true
      email.readOnly = token.readOnly = true
      status.textContent = send ? tr('Sender kode …') : tr('Sjekker koden …')
      try {
        const address = email.value.trim()
        if (send) {
          await profileRequest('sendCode', { email: address }, key)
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
        if (!send) token.select()
      } finally {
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

export async function rushProfile(key) {
  const profile = await profileRequest('read', {}, key)
  return profile.emailVerified ? profile : confirmEmail('verify', { id: profile.id }, key)
}
