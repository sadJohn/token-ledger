import { beforeEach, describe, expect, it, vi } from 'vitest'

const exec = vi.fn()
const checkNotifySignV2 = vi.fn()
vi.mock('alipay-sdk', () => ({
  AlipaySdk: class {
    exec = exec
    checkNotifySignV2 = checkNotifySignV2
    pageExecute = vi.fn()
  },
}))

const { AlipayService } = await import('../src/modules/payments/alipay.service.js')

function makeService() {
  return new AlipayService({
    appId: 'app-1',
    gateway: 'https://example.com/gateway.do',
    privateKey: 'pk',
    publicKey: 'pub',
    notifyUrl: 'https://example.com/notify',
    returnUrl: 'https://example.com/result',
  })
}

describe('AlipayService.queryTrade', () => {
  beforeEach(() => exec.mockReset())

  it('调用 alipay.trade.query 并只返回白名单字段', async () => {
    exec.mockResolvedValue({
      code: '10000',
      msg: 'Success',
      tradeStatus: 'TRADE_SUCCESS',
      tradeNo: '2026121400001',
      totalAmount: '10.00',
      buyerLogonId: 'should-not-leak',
    })

    const result = await makeService().queryTrade('TL20261214000001')

    expect(exec).toHaveBeenCalledWith(
      'alipay.trade.query',
      { bizContent: { out_trade_no: 'TL20261214000001' } },
      { validateSign: true },
    )
    expect(result).toEqual({
      code: '10000',
      msg: 'Success',
      subCode: undefined,
      tradeStatus: 'TRADE_SUCCESS',
      tradeNo: '2026121400001',
      totalAmount: '10.00',
    })
  })
})

describe('AlipayService.closeTrade', () => {
  beforeEach(() => exec.mockReset())

  it('调用 alipay.trade.close 并返回 code/subCode', async () => {
    exec.mockResolvedValue({
      code: '40004',
      msg: 'Business Failed',
      subCode: 'ACQ.TRADE_NOT_EXIST',
    })

    const result = await makeService().closeTrade('TL20261214000001')

    expect(exec).toHaveBeenCalledWith(
      'alipay.trade.close',
      { bizContent: { out_trade_no: 'TL20261214000001' } },
      { validateSign: true },
    )
    expect(result).toEqual({
      code: '40004',
      msg: 'Business Failed',
      subCode: 'ACQ.TRADE_NOT_EXIST',
    })
  })
})

describe('AlipayService.verifyNotifySign', () => {
  it('委托 SDK 的 checkNotifySignV2 做原始报文验签', () => {
    checkNotifySignV2.mockReset()
    checkNotifySignV2.mockReturnValue(true)
    const raw = { out_trade_no: 'TL1', total_amount: '10.00', sign: 's' }

    expect(makeService().verifyNotifySign(raw)).toBe(true)
    expect(checkNotifySignV2).toHaveBeenCalledWith(raw)
  })
})
