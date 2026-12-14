import type { AnyRouter } from '@tanstack/react-router'

const FALLBACK_PATH = '/'

/**
 * 归一化登录后的跳转地址，只允许站内路径，避免开放重定向。
 * 解析时以固定 origin 为基准，可顺带拦截制表符/换行等会被 URL 规范化成 `//host` 的绕过写法。
 */
export function safeRedirectPath(value: unknown, fallback = FALLBACK_PATH): string {
  if (typeof value !== 'string' || !value.startsWith('/')) {
    return fallback
  }

  const base = 'http://internal.invalid'

  try {
    const url = new URL(value, base)
    if (url.origin !== base) {
      return fallback
    }
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

/**
 * 程序化跳转统一入口：目标地址先做站内校验，再交给路由按 href 解析 pathname/search/hash。
 */
export function navigateSafely(router: AnyRouter, path: unknown): Promise<void> {
  return router.navigate({ href: safeRedirectPath(path) })
}
