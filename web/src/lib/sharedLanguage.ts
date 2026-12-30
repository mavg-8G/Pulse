import { useSyncExternalStore } from 'react'

export type SharedLanguage = 'es' | 'en'
const key = 'pulse-shared-language'
let current: SharedLanguage = 'es'
const listeners = new Set<() => void>()
try { if (localStorage.getItem(key) === 'en') current = 'en' } catch { /* optional preference */ }

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function snapshot() { return current }
export function getLanguage() { return current }
function publish(language: SharedLanguage) {
  if (current === language) return
  current = language
  for (const listener of listeners) listener()
}

// The signed-in account saves its choice; local storage keeps it across tabs.
export function setSharedLanguage(language: SharedLanguage) {
  publish(language)
  try { localStorage.setItem(key, language) } catch { /* keep the in-memory choice */ }
}
export function useSharedLanguage() {
  return useSyncExternalStore<SharedLanguage>(subscribe, snapshot, () => 'es')
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) publish(event.newValue === 'en' ? 'en' : 'es')
  })
}

/** Format a date-only value without shifting its calendar day across time zones. */
export function sharedDate(value: string, language: SharedLanguage) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(`${value}T12:00:00Z`)
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) return value
  return new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-ES', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
}
