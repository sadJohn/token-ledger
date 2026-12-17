import { Inject, Injectable } from '@nestjs/common'
import { centsToYuan } from '@repo/shared'
import { AlipaySdk, type AlipaySdkConfig } from 'alipay-sdk'

/** 支付宝沙箱接入参数，由 PaymentsModule 从 ConfigService 装配后注入。 */
export interface AlipayOptions {
  appId: string
  gateway: string
  privateKey: string
  publicKey: string
  notifyUrl: string
  returnUrl: string
}

/** 注入令牌用 Symbol，避免与其他模块的字符串令牌意外重名。 */
export const ALIPAY_OPTIONS = Symbol('ALIPAY_OPTIONS')

/** 主动查单的白名单结果，避免把渠道返回的其他字段带出边界。 */
export interface TradeQueryResult {
  code: string
  msg: string
  subCode?: string
  tradeStatus?: string
  tradeNo?: string
  totalAmount?: string
}

/** 关单结果：调用方把 ACQ.TRADE_NOT_EXIST 视为已关闭。 */
export interface TradeCloseResult {
  code: string
  msg: string
  subCode?: string
}

/** 渠道退款结果：code === '10000' 视为退款受理成功。 */
export interface TradeRefundResult {
  code: string
  msg: string
  subCode?: string
  tradeNo?: string
}

/** 退款查询结果：refundStatus === 'REFUND_SUCCESS' 视为渠道实际已退款。 */
export interface RefundQueryResult {
  code: string
  msg: string
  subCode?: string
  refundStatus?: string
}

/**
 * 环境变量里的密钥以单行字符串保存，换行写作字面量 \n；
 * SDK 需要真实换行的 PEM，这里统一还原（已是真实换行时保持原样）。
 */
function normalizeKey(key: string): string {
  return key.includes('\\n') ? key.replaceAll('\\n', '\n') : key
}

@Injectable()
export class AlipayService {
  private readonly sdk: AlipaySdk
  private readonly returnUrl: string
  private readonly notifyUrl: string

  constructor(@Inject(ALIPAY_OPTIONS) options: AlipayOptions) {
    const privateKey = normalizeKey(options.privateKey)
    const config: AlipaySdkConfig = {
      appId: options.appId,
      privateKey,
      alipayPublicKey: normalizeKey(options.publicKey),
      gateway: options.gateway,
      signType: 'RSA2',
    }
    // SDK 默认按 PKCS1（RSA PRIVATE KEY）包装私钥；带 PKCS8 头的密钥必须显式声明，
    // 否则 SDK 会把 PKCS8 头原样拼进 PKCS1 块导致签名时报 DECODER unsupported。
    if (privateKey.includes('-----BEGIN PRIVATE KEY-----')) {
      config.keyType = 'PKCS8'
    }

    this.sdk = new AlipaySdk(config)
    this.returnUrl = options.returnUrl
    this.notifyUrl = options.notifyUrl
  }

  /**
   * 生成电脑网站支付（alipay.trade.page.pay）跳转链接。
   * 金额必须经 centsToYuan 转成两位小数元字符串，防止浮点误差导致金额不一致。
   */
  createPagePayUrl(input: { outTradeNo: string; amountCents: number; subject: string }): string {
    // 与官方 README 一致的三参数签名：pageExecute(method, httpMethod, bizParams)
    return this.sdk.pageExecute('alipay.trade.page.pay', 'GET', {
      returnUrl: this.returnUrl,
      notifyUrl: this.notifyUrl,
      bizContent: {
        out_trade_no: input.outTradeNo,
        total_amount: centsToYuan(input.amountCents),
        subject: input.subject,
        product_code: 'FAST_INSTANT_TRADE_PAY',
      },
    })
  }

  /**
   * 主动查单：用于 BullMQ 补偿与关单前二次确认。
   * 传 validateSign 让 SDK 校验渠道响应的 RSA2 签名，防止伪造响应。
   */
  async queryTrade(outTradeNo: string): Promise<TradeQueryResult> {
    const result = await this.sdk.exec(
      'alipay.trade.query',
      { bizContent: { out_trade_no: outTradeNo } },
      { validateSign: true },
    )

    return {
      code: result.code,
      msg: result.msg,
      subCode: result.subCode,
      tradeStatus: result.tradeStatus,
      tradeNo: result.tradeNo,
      totalAmount: result.totalAmount,
    }
  }

  /** 关闭渠道交易；调用方负责把 ACQ.TRADE_NOT_EXIST 视为已关闭。 */
  async closeTrade(outTradeNo: string): Promise<TradeCloseResult> {
    const result = await this.sdk.exec(
      'alipay.trade.close',
      { bizContent: { out_trade_no: outTradeNo } },
      { validateSign: true },
    )

    return { code: result.code, msg: result.msg, subCode: result.subCode }
  }

  /**
   * 渠道退款：out_request_no 用 refundNo 做幂等，refund_amount 必须经 centsToYuan 转两位小数元。
   * 调用方负责把非 10000 或抛错转成「查询判定」，不在此处吞异常。
   */
  async refundTrade(input: {
    outTradeNo: string
    refundNo: string
    refundAmountCents: number
  }): Promise<TradeRefundResult> {
    const result = await this.sdk.exec(
      'alipay.trade.refund',
      {
        bizContent: {
          out_trade_no: input.outTradeNo,
          out_request_no: input.refundNo,
          refund_amount: centsToYuan(input.refundAmountCents),
        },
      },
      { validateSign: true },
    )

    return {
      code: result.code,
      msg: result.msg,
      subCode: result.subCode,
      tradeNo: result.tradeNo,
    }
  }

  /**
   * 退款查询：渠道退款抛错/超时时用它确认实际退款结果，
   * refundStatus === 'REFUND_SUCCESS' 视为渠道已退款，避免「扣了积分但钱没退」。
   */
  async queryRefund(input: { outTradeNo: string; refundNo: string }): Promise<RefundQueryResult> {
    const result = await this.sdk.exec(
      'alipay.trade.fastpay.refund.query',
      {
        bizContent: {
          out_trade_no: input.outTradeNo,
          out_request_no: input.refundNo,
        },
      },
      { validateSign: true },
    )

    return {
      code: result.code,
      msg: result.msg,
      subCode: result.subCode,
      refundStatus: result.refundStatus,
    }
  }

  /** 回调验签：使用原始（未 URL decode）表单值，对应 SDK 的 V2 语义。 */
  verifyNotifySign(rawParams: Record<string, string>): boolean {
    return this.sdk.checkNotifySignV2(rawParams)
  }
}
