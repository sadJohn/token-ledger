import { DEFAULT_LANGUAGE, type Language, messages } from './messages.js'

/** 从 Accept-Language 解析受支持的语言，未命中时回退默认语言。 */
export function resolveLanguage(acceptLanguage?: string): Language {
  if (!acceptLanguage) return DEFAULT_LANGUAGE
  return acceptLanguage.toLowerCase().includes('en') ? 'en-US' : DEFAULT_LANGUAGE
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
