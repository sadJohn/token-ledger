export const enUS = {
  common: {
    ok: 'Operation succeeded',
    internal_error: 'Internal server error, please try again later',
    validation_error: 'Request validation failed',
    unauthorized: 'Unauthorized or session expired',
    forbidden: 'You do not have permission to access this resource',
    not_found: 'The requested resource was not found',
    loading: 'Loading…',
  },
  nav: {
    login: 'Sign in',
    logout: 'Sign out',
    wallet: 'Wallet',
  },
  catalog: {
    title: 'Credits Store',
    buy: 'Buy now',
    type: {
      POINT_PACK: 'Point Pack',
      SUBSCRIPTION: 'Subscription',
    },
  },
  products: {
    point_pack_1000: {
      name: 'Point Pack · 1000 Credits',
    },
    subscription_30d: {
      name: 'Subscription · 30 Days',
    },
  },
  auth: {
    title: 'Sign in or sign up',
    email: 'Email',
    password: 'Password',
    signIn: 'Sign in',
    signUp: 'Sign up',
    failed: 'Sign-in failed, please try again',
  },
  cashier: {
    title: 'Cashier',
    order_no: 'Order No.',
    amount: 'Amount due',
    status: 'Status',
    open_alipay: 'Open Alipay cashier',
    waiting: 'Waiting for payment… {{time}} left',
    expired: 'Order expired, please place a new order',
    success: 'Payment succeeded',
  },
  order: {
    status: {
      PENDING: 'Pending payment',
      PAYING: 'Processing payment',
      PAID: 'Paid',
      CLOSED: 'Closed',
      REFUNDED: 'Refunded',
      PARTIALLY_REFUNDED: 'Partially refunded',
    },
  },
  result: {
    title: 'Payment result',
    missing_order: 'Missing order number, unable to look up the payment result',
    back: 'Back to store',
  },
  wallet: {
    title: 'My Wallet',
    balance: 'Credit balance',
    subscription_expires: 'Subscription expires',
    playground: {
      title: 'Prompt Playground',
      prompt: 'Prompt',
      points: 'Credits to consume',
      run: 'Run',
      reply: '{{points}} credits consumed this time',
    },
    concurrency: {
      title: 'Concurrent deduction stress test',
      count: 'Concurrent requests',
      run: 'Start stress test',
      result: '{{success}} succeeded, {{failed}} rejected for insufficient balance',
    },
  },
  playground: {
    mock_reply: 'Mock reply: request processed, {{points}} credits consumed.',
  },
} as const
