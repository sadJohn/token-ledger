import type { ApiResponse } from '@repo/shared'
import { ErrorCode, MessageKey } from '@repo/shared'
import ky from 'ky'
import { i18n } from '@/i18n'
import { ApiError } from './api-error'

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api'

/** 业务成功码之外一律抛 ApiError，保证调用方拿到的始终是 data 本身。 */
export function unwrapEnvelope<T>(body: ApiResponse<T>, status = 200): T {
  if (body.code === ErrorCode.Success) {
    return body.data
  }

  throw new ApiError(body.message, {
    code: body.code,
    messageKey: body.messageKey,
    status,
  })
}

/** 响应体可能不是 JSON（如网关错误页），解析失败返回 null 由调用方兜底。 */
async function parseEnvelope(response: Response): Promise<ApiResponse<unknown> | null> {
  try {
    return (await response.clone().json()) as ApiResponse<unknown>
  } catch {
    return null
  }
}

export const api = ky.create({
  prefix: apiBaseUrl,
  // 前端 5173 与 API 3000 跨源，Better Auth 会话 Cookie 必须显式携带
  credentials: 'include',
  hooks: {
    beforeRequest: [
      ({ request }) => {
        // 显式传当前界面语言，避免后端被浏览器 Accept-Language 里的兜底英文误判
        request.headers.set('Accept-Language', i18n.language)
      },
    ],
    afterResponse: [
      async ({ response }) => {
        const body = await parseEnvelope(response)

        if (!response.ok) {
          throw new ApiError(body?.message ?? response.statusText, {
            code: body?.code ?? ErrorCode.InternalError,
            messageKey: body?.messageKey ?? MessageKey.InternalError,
            status: response.status,
            body: body ?? undefined,
          })
        }

        if (body) {
          // 仅做信封校验：成功时原始 Response 仍需交还调用方自行解包
          void unwrapEnvelope(body, response.status)
        }
      },
    ],
  },
})

/** GET 请求并直接返回信封中的 data，非 2xx 与业务失败均由 api 拦截器抛 ApiError。 */
export async function apiGet<T>(path: string): Promise<T> {
  const body = await api.get(path).json<ApiResponse<T>>()
  return unwrapEnvelope(body)
}

/** POST 请求并直接返回信封中的 data，json 省略时不携带请求体。 */
export async function apiPost<T>(path: string, json?: unknown): Promise<T> {
  const body = await api.post(path, { json }).json<ApiResponse<T>>()
  return unwrapEnvelope(body)
}
