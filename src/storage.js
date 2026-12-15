// If the browser denies access or exhausts its quota, keep this tab playable.
const temporary = new Map()
export const storage = {
  getItem(key) {
    if (temporary.has(key)) return temporary.get(key)
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key, value) {
    try {
      localStorage.setItem(key, value)
      temporary.delete(key)
    } catch {
      temporary.set(key, String(value))
    }
  },
}
export function sessionOnly(key) {
  return temporary.has(key)
}
