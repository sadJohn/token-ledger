import { DEFAULT_LANGUAGE, type Language, messages } from './messages.js'

/** 把单个 Accept-Language 语言标签映射为受支持的站点语言，未命中返回 null。 */
function matchLanguage(tag: string): Language | null {
  if (tag === 'en' || tag.startsWith('en-')) return 'en-US'
  if (tag === 'zh' || tag.startsWith('zh-')) return 'zh-CN'
  return null
}

/**
 * 从 Accept-Language 解析受支持的语言：按请求头顺序取第一个命中的语言，未命中时回退默认语言。
 * 不能简单判断整串是否包含 en——中文浏览器常见的 `zh-CN,zh;q=0.9,en;q=0.8`
 * 会把兜底的 en 误判为首选语言；前端请求则由 ky 显式携带当前界面语言。
 */
export function resolveLanguage(acceptLanguage?: string): Language {
  if (!acceptLanguage) return DEFAULT_LANGUAGE

  for (const part of acceptLanguage.split(',')) {
    const tag = part.split(';')[0]?.trim().toLowerCase() ?? ''
    const language = matchLanguage(tag)
    if (language) return language
  }

  return DEFAULT_LANGUAGE
}

/**
 * 按 Key 翻译并做 {name} 插值。
 * Key 缺失时回退默认语言，仍缺失则原样返回 Key，保证响应 message 永不为空。
 */
export function translate(
  key: string,
  options: { lang?: Language; params?: Record<string, string | number> } = {},
): string {
  const { lang = DEFAULT_LANGUAGE, params } = options
  const template = messages[lang][key] ?? messages[DEFAULT_LANGUAGE][key] ?? key
  if (!params) return template

  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    return String(params[name] ?? `{${name}}`)
  })
}
