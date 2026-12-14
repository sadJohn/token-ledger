export const zhCN = {
  common: {
    ok: '操作成功',
    internal_error: '服务器内部错误，请稍后重试',
    validation_error: '请求参数校验失败',
    unauthorized: '未登录或登录已过期',
    forbidden: '没有访问权限',
    not_found: '请求的资源不存在',
    loading: '加载中…',
  },
  nav: {
    login: '登录',
    logout: '退出登录',
  },
  catalog: {
    title: '算力商城',
    buy: '立即购买',
    type: {
      POINT_PACK: '算力点卡',
      SUBSCRIPTION: '订阅会员',
    },
  },
  products: {
    point_pack_1000: {
      name: '算力点卡 · 1000 积分',
    },
    subscription_30d: {
      name: '订阅会员 · 30 天',
    },
  },
} as const
