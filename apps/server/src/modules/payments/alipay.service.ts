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
  createPagePayUrl(input: { orderNo: string; amountCents: number; subject: string }): string {
    // 与官方 README 一致的三参数签名：pageExecute(method, httpMethod, bizParams)
    return this.sdk.pageExecute('alipay.trade.page.pay', 'GET', {
      returnUrl: this.returnUrl,
      notifyUrl: this.notifyUrl,
      bizContent: {
        out_trade_no: input.orderNo,
        total_amount: centsToYuan(input.amountCents),
        subject: input.subject,
        product_code: 'FAST_INSTANT_TRADE_PAY',
      },
    })
  }
}
