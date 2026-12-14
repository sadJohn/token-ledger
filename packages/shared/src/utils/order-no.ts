import dayjs from 'dayjs'

export type OrderNoPrefix = 'TL' | 'RF'

const MAX_DAILY_SEQ = 999_999

/**
 * 业务单号：前缀 + 秒级时间戳 + 6 位日序列，共 22 位（spec §3.7）。
 * 时间用本地时区格式化（与本仓库 dayjs 默认行为一致），seq 越界直接抛 RangeError，
 * 避免生成位数不足或溢出的单号污染支付宝 out_trade_no / out_request_no。
 */
export function buildOrderNo(prefix: OrderNoPrefix, time: Date, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > MAX_DAILY_SEQ) {
    throw new RangeError(`订单日序列必须为 1..${MAX_DAILY_SEQ} 的整数，实际收到 ${seq}`)
  }

  return `${prefix}${dayjs(time).format('YYYYMMDDHHmmss')}${String(seq).padStart(6, '0')}`
}
