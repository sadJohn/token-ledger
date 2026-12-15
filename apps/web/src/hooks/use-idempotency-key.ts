import { useMemo, useRef } from 'react'
import { newIdempotencyKey } from '@/lib/utils'

interface IdempotencyKeyControl {
  /** 取当前提交意图的幂等键：为空则生成，重试时复用同一个键。 */
  getOrCreate: () => string
  /** 结束当前意图：清空后下一次调用会生成新键，保证用户主动再提交时正常生效。 */
  clear: () => void
}

/**
 * 管理一次“用户提交意图”的幂等键，避免请求重试/误连点被服务端重复扣费。
 */
export function useIdempotencyKey(): IdempotencyKeyControl {
  const keyRef = useRef<string | null>(null)

  return useMemo<IdempotencyKeyControl>(
    () => ({
      getOrCreate: () => {
        if (!keyRef.current) {
          keyRef.current = newIdempotencyKey()
        }
        return keyRef.current
      },
      clear: () => {
        keyRef.current = null
      },
    }),
    [],
  )
}
