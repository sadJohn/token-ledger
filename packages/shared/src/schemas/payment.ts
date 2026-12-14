import { z } from 'zod'

/** 发起支付宝电脑网站支付的入参。 */
export const pagePayRequestSchema = z.object({ orderNo: z.string().min(1).max(64) })
export type PagePayRequest = z.infer<typeof pagePayRequestSchema>

/** 支付发起结果：前端拿 payUrl 打开支付宝收银台。 */
export const pagePayResultSchema = z.object({ payUrl: z.url() })
export type PagePayResult = z.infer<typeof pagePayResultSchema>
