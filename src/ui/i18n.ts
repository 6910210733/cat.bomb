import { useSyncExternalStore } from 'react'

export type Lang = 'th' | 'en'

const STORAGE_KEY = 'ekittens-lang'

let currentLang: Lang = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'th' || saved === 'en') return saved
  } catch {
    // ignore storage errors
  }
  return 'th'
})()

const listeners = new Set<() => void>()

export function getLang(): Lang {
  return currentLang
}

export function setLang(lang: Lang) {
  if (currentLang === lang) return
  currentLang = lang
  try {
    localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // ignore storage errors
  }
  listeners.forEach((fn) => fn())
}

export function toggleLang() {
  setLang(currentLang === 'th' ? 'en' : 'th')
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    getLang,
    () => 'th',
  )
}

export const t = <T,>(lang: Lang, th: T, en: T): T => (lang === 'th' ? th : en)
