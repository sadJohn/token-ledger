import { useCallback, useRef, useState } from 'react'

interface SingleFlightControl {
  /** 是否有任务正在执行，用于驱动按钮禁用、loading 文案等 UI 状态 */
  pending: boolean
  /** 执行任务：已有任务在执行时直接跳过并返回 false，否则执行并返回 true */
  run: (task: () => Promise<void>) => Promise<boolean>
}

/**
 * 异步任务单飞控制：用 ref 做同步互斥锁，避免 state 尚未刷新时连点导致任务并发执行。
 */
export function useSingleFlight(): SingleFlightControl {
  const lockedRef = useRef(false)
  const [pending, setPending] = useState(false)

  const run = useCallback(async (task: () => Promise<void>): Promise<boolean> => {
    if (lockedRef.current) {
      return false
    }

    lockedRef.current = true
    setPending(true)
    try {
      await task()
      return true
    } finally {
      lockedRef.current = false
      setPending(false)
    }
  }, [])

  return { pending, run }
}
