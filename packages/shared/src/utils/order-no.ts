import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc.js'

dayjs.extend(utc)

export type OrderNoPrefix = 'TL' | 'RF'

const MAX_DAILY_SEQ = 999_999

/**
 * 业务单号：前缀 + 秒级 UTC 时间戳 + 6 位日序列，共 22 位（spec §3.7）。
 * 时间固定按 UTC 格式化，屏蔽部署环境时区差异；面向用户的日期展示应以 createdAt 按用户时区渲染。
 * seq 越界直接抛 RangeError，避免生成位数不足或溢出的单号污染支付宝 out_trade_no / out_request_no。
 */
export function buildOrderNo(prefix: OrderNoPrefix, time: Date, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > MAX_DAILY_SEQ) {
    throw new RangeError(`订单日序列必须为 1..${MAX_DAILY_SEQ} 的整数，实际收到 ${seq}`)
  }

  return `${prefix}${dayjs.utc(time).format('YYYYMMDDHHmmss')}${String(seq).padStart(6, '0')}`
}

/** 日序列分片的 UTC 日期（yyyyMMdd），与单号内时间戳保持同一时区口径。 */
export function formatOrderNoDay(time: Date): string {
  return dayjs.utc(time).format('YYYYMMDD')
}
