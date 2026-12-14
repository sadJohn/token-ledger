import Big from 'big.js'

/**
 * 分 -> 元字符串（两位小数，四舍五入）。
 * 支付宝 total_amount 只接受两位小数的元，且必须避免 JS 原生浮点误差（见 Review Focus 第 4 条）。
 */
export function centsToYuan(cents: number): string {
  return new Big(cents).div(100).toFixed(2, Big.roundHalfUp)
}

/** 元字符串 -> 分整数，四舍五入（显式指定 Big.roundHalfUp，避免受全局 Big.RM 影响）。 */
export function yuanToCents(yuan: string): number {
  return new Big(yuan).times(100).round(0, Big.roundHalfUp).toNumber()
}
