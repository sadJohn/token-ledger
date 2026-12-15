import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

/** 生成一次“用户提交意图”的幂等键，供需要去重扣费/防重复提交的请求使用。 */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}
