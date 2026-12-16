/** 管理员门禁：仅 role === 'ADMIN' 可进入管理后台，缺失角色一律按普通用户处理。 */
export function canAccessAdmin(user: { role?: string } | null): boolean {
  return user?.role === 'ADMIN'
}
