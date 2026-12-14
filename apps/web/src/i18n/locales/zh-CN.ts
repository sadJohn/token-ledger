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
  auth: {
    title: '登录或注册',
    email: '邮箱',
    password: '密码',
    signIn: '登录',
    signUp: '注册',
    failed: '登录失败，请重试',
  },
  cashier: {
    title: '收银台',
    order_no: '订单号',
    amount: '应付金额',
    status: '状态',
    open_alipay: '打开支付宝收银台',
    waiting: '等待支付中… 剩余 {{time}}',
    expired: '订单已过期，请重新下单',
    success: '支付成功',
  },
  order: {
    status: {
      PENDING: '待支付',
      PAYING: '支付处理中',
      PAID: '已支付',
      CLOSED: '已关闭',
      REFUNDED: '已退款',
      PARTIALLY_REFUNDED: '部分退款',
    },
  },
  result: {
    title: '支付结果',
    missing_order: '缺少订单号，无法查询支付结果',
    back: '返回商城',
  },
} as const
