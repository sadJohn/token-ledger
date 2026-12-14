import { createAuthClient } from 'better-auth/react'
import { apiBaseUrl } from './api-client'

/** 后端 Better Auth 挂在 /api/auth 下，baseURL 需与其保持一致 */
export const authClient = createAuthClient({ baseURL: `${apiBaseUrl}/auth` })
