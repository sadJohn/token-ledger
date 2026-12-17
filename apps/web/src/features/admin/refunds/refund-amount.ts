// 仅允许非负金额且最多两位小数（对应分）；空串与「1.」等中间态放行
const YUAN_INPUT_PATTERN = /^(\d+(\.\d{0,2})?)?$/

/** 输入/粘贴金额时识别非法或超过两位小数的内容，不接受则保留上一次的值。 */
export function acceptYuanInput(previous: string, next: string): string {
  return YUAN_INPUT_PATTERN.test(next) ? next : previous
}

/** 退款金额是否超出可退额度（分）；后端事务内仍会再做一次权威校验。 */
export function exceedsRefundable(amountCents: number, refundableAmountCents: number): boolean {
  return amountCents > refundableAmountCents
}
