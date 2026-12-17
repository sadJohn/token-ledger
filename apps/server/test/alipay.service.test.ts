import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { AlipayService } from '../src/modules/payments/alipay.service.js'

function options() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  return {
    appId: '9021000000000000',
    gateway: 'https://openapi-sandbox.dl.alipaydev.com/gateway.do',
    privateKey,
    publicKey,
    notifyUrl: 'https://example.com/api/payments/alipay/notify',
    returnUrl: 'http://localhost:5173/checkout/result',
  }
}

describe('AlipayService.createPagePayUrl', () => {
  it('1999 分转成 total_amount 字符串 "19.99"', () => {
    const url = new AlipayService(options()).createPagePayUrl({
      outTradeNo: 'TL20261213173005000123',
      amountCents: 1999,
      subject: 'products.point_pack_1000.name',
    })
    const bizContent = JSON.parse(new URL(url).searchParams.get('biz_content') ?? '{}')

    expect(bizContent.total_amount).toBe('19.99')
    expect(bizContent.out_trade_no).toBe('TL20261213173005000123')
    expect(bizContent.product_code).toBe('FAST_INSTANT_TRADE_PAY')
  })

  it('跳转 URL 带 method、return_url 与 notify_url', () => {
    const url = new URL(
      new AlipayService(options()).createPagePayUrl({
        outTradeNo: 'TL20261213173005000123',
        amountCents: 1000,
        subject: 's',
      }),
    )

    expect(url.searchParams.get('method')).toBe('alipay.trade.page.pay')
    expect(url.searchParams.get('return_url')).toBe('http://localhost:5173/checkout/result')
    expect(url.searchParams.get('notify_url')).toBe(
      'https://example.com/api/payments/alipay/notify',
    )
    expect(url.searchParams.get('sign')).toBeTruthy()
  })
})
