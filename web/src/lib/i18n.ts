import { getLanguage, useSharedLanguage } from './sharedLanguage'

/** Use inside components so a language change triggers a fresh render. */
export function useText() {
  const language = useSharedLanguage()
  return (es: string, en: string) => language === 'en' ? en : es
}

/** For pure formatting helpers called during a render. */
export function text(es: string, en: string) { return getLanguage() === 'en' ? en : es }
export function locale() { return getLanguage() === 'en' ? 'en-US' : 'es-EC' }
export function legalPage(page: 'privacy' | 'terms', hash = '') {
  const english = getLanguage() === 'en'
  return `/${english ? page : page === 'privacy' ? 'privacidad' : 'terminos'}${english && page === 'privacy' && hash === '#gmail' ? '#google' : hash}`
}
