import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // 余额/订单状态都由回调与异步任务推进，缓存即“过期”，任何挂载或切回窗口都应重新取数。
      staleTime: 0,
    },
  },
})
