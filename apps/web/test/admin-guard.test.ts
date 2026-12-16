import { describe, expect, it } from 'vitest'
import { canAccessAdmin } from '@/features/admin/admin-guard'

describe('canAccessAdmin', () => {
  it('仅 ADMIN 放行', () => {
    expect(canAccessAdmin({ role: 'ADMIN' })).toBe(true)
    expect(canAccessAdmin({ role: 'USER' })).toBe(false)
    expect(canAccessAdmin({})).toBe(false)
    expect(canAccessAdmin(null)).toBe(false)
  })
})
