import english from './en.json' with { type: 'json' }

export function gameLanguage(language) {
  return /^(nb|nn|no)(?:[-_]|$)/i.test(language || '') ? 'nb' : 'en'
}

export const language =
  typeof document === 'undefined'
    ? 'nb'
    : gameLanguage(globalThis.navigator?.languages?.[0] || globalThis.navigator?.language)
const words = new Map(Object.entries(english))

export function t(text, ...values) {
  const translated = language === 'en' ? (words.get(text) ?? text) : text
  return values.length ? translated.replace(/\{(\d+)\}/g, (_, i) => values[i]) : translated
}

// Translate static templates once, before user names or other player content is inserted.
export function translatePage(root, extra) {
  if (root.nodeType === 9) root.documentElement.lang = language
  if (language !== 'en') return
  if (extra) for (const [key, value] of Object.entries(extra)) words.set(key, value)
  if (root.nodeType === 9) {
    root.title = t(root.title)
    root = root.body
  }
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node; (node = walker.nextNode());) {
    if (node.parentElement?.closest('script,style,noscript,[translate="no"]')) continue
    const key = node.data.trim().replace(/\s+/g, ' ')
    if (key && words.has(key)) node.data = node.data.replace(/\S[\s\S]*\S|\S/, () => words.get(key))
  }
  for (const key of ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder']) {
    if (root.hasAttribute?.(key)) root.setAttribute(key, t(root.getAttribute(key)))
    for (const el of root.querySelectorAll('[' + key + ']')) el.setAttribute(key, t(el.getAttribute(key)))
  }
}

export const decimal = language === 'nb' ? ',' : '.'

export function trickLabel(label) {
  if (language === 'nb' || !label) return label
  return label
    .split(' + ')
    .map((part) => {
      const turn = /^(\d+°) (venstre|høyre)$/.exec(part)
      return turn ? turn[1] + ' ' + t(turn[2]) : t(part)
    })
    .join(' + ')
}
