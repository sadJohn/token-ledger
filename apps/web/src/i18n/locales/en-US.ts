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
} as const
