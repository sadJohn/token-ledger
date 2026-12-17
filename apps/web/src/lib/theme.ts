import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'theme'
const listeners = new Set<() => void>()
let currentTheme: Theme = 'dark'

function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
}

/** 启动时从本地存储恢复主题，未设置过时沿用原来的暗色默认。 */
export function initTheme(): void {
  const stored = localStorage.getItem(STORAGE_KEY)
  currentTheme = stored === 'light' ? 'light' : 'dark'
  applyTheme(currentTheme)
}

export function setTheme(theme: Theme): void {
  currentTheme = theme
  localStorage.setItem(STORAGE_KEY, theme)
  applyTheme(theme)
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 当前主题与切换方法：仅 light / dark 两种状态。 */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const theme = useSyncExternalStore(subscribe, () => currentTheme)
  return {
    theme,
    toggleTheme: () => setTheme(currentTheme === 'dark' ? 'light' : 'dark'),
  }
}
