import { ErrorCode, MessageKey, type ProductDto } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { OrderNoService } from '../src/modules/order-no/order-no.service.js'
import type { OrderJobsService } from '../src/modules/orders/jobs/order-jobs.service.js'
import type { OrdersRepository, OrderWithProduct } from '../src/modules/orders/orders.repository.js'
import { OrdersService } from '../src/modules/orders/orders.service.js'
import type { ProductsService } from '../src/modules/products/products.service.js'

const PRODUCT: ProductDto = {
  id: '0192f4c2-0000-7000-8000-000000000001',
  nameKey: 'products.point_pack_1000.name',
  type: 'POINT_PACK',
  priceCents: 1999,
  pointsAmount: 1000,
  durationDays: 0,
}

const CREATED_AT = new Date('2026-12-14T00:00:00.000Z')

/** 仓储替身：insert 回显入参并补主键与时间戳，避免测试连库。 */
function fakeRepository() {
  const insert = vi.fn(async (values: Record<string, unknown>) => ({
    ...values,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }))
  const findWithProductByOrderNo = vi.fn(async (): Promise<OrderWithProduct | null> => null)
  const findWithProductByOutTradeNo = vi.fn(async (): Promise<OrderWithProduct | null> => null)

  return {
    repository: {
      insert,
      findWithProductByOrderNo,
      findWithProductByOutTradeNo,
    } as unknown as OrdersRepository,
    insert,
    findWithProductByOrderNo,
    findWithProductByOutTradeNo,
  }
}

function fakeProducts(product: ProductDto | null) {
  return { findActiveById: vi.fn(async () => product) } as unknown as ProductsService
}

function fakeOrderNo(next: () => Promise<string>) {
  return { next: vi.fn(next) } as unknown as OrderNoService
}

function fakeOrderJobs(enqueue: () => Promise<void> = async () => undefined) {
  const enqueueOrderJobs = vi.fn(enqueue)
  return {
    orderJobs: { enqueueOrderJobs } as unknown as OrderJobsService,
    enqueueOrderJobs,
  }
}

describe('OrdersService.create', () => {
  it('商品不存在时抛 PRODUCT_NOT_FOUND（404），且不写入订单行', async () => {
    const { repository, insert } = fakeRepository()
    const service = new OrdersService(
      repository,
      fakeProducts(null),
      fakeOrderNo(async () => 'TL20261214000001'),
      fakeOrderJobs().orderJobs,
    )

    const error = await service
      .create('u1', { productId: PRODUCT.id })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.ProductNotFound)
    expect((error as BusinessException).getStatus()).toBe(404)
    expect(insert).not.toHaveBeenCalled()
  })

  it('单号服务不可用时异常透传，且不写入订单行', async () => {
    const { repository, insert } = fakeRepository()
    const orderNoError = new BusinessException(
      ErrorCode.OrderNoUnavailable,
      MessageKey.OrderNoUnavailable,
      undefined,
      503,
    )
    const service = new OrdersService(
      repository,
      fakeProducts(PRODUCT),
      fakeOrderNo(async () => {
        throw orderNoError
      }),
      fakeOrderJobs().orderJobs,
    )

    const error = await service
      .create('u1', { productId: PRODUCT.id })
      .catch((caught: unknown) => caught)

    expect(error).toBe(orderNoError)
    expect(insert).not.toHaveBeenCalled()
  })

  it('正常下单时金额取商品价、状态为 PENDING、单号取自号服务', async () => {
    const { repository, insert } = fakeRepository()
    const { orderJobs, enqueueOrderJobs } = fakeOrderJobs()
    const service = new OrdersService(
      repository,
      fakeProducts(PRODUCT),
      fakeOrderNo(async () => 'TL20261214000001'),
      orderJobs,
    )

    const created = await service.create('u1', { productId: PRODUCT.id })

    expect(created).toEqual({
      orderNo: 'TL20261214000001',
      productId: PRODUCT.id,
      productNameKey: PRODUCT.nameKey,
      amountCents: 1999,
      status: 'PENDING',
      expiredAt: expect.any(String),
      paidAt: null,
      createdAt: CREATED_AT.toISOString(),
    })
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        orderNo: 'TL20261214000001',
        productId: PRODUCT.id,
        amountCents: 1999,
        status: 'PENDING',
      }),
    )
    expect(enqueueOrderJobs).toHaveBeenCalledWith('TL20261214000001', expect.any(Date))
  })

  it('延时任务投递失败时下单仍成功返回，不因队列故障回滚订单', async () => {
    const { repository } = fakeRepository()
    const { orderJobs, enqueueOrderJobs } = fakeOrderJobs(async () => {
      throw new Error('redis down')
    })
    const service = new OrdersService(
      repository,
      fakeProducts(PRODUCT),
      fakeOrderNo(async () => 'TL20261214000003'),
      orderJobs,
    )

    const created = await service.create('u1', { productId: PRODUCT.id })

    expect(enqueueOrderJobs).toHaveBeenCalledWith('TL20261214000003', expect.any(Date))
    expect(created.orderNo).toBe('TL20261214000003')
    expect(created.status).toBe('PENDING')
  })
})

describe('OrdersService.getOwnedOrder', () => {
  it('命中他人订单时抛 ORDER_NOT_FOUND，不泄露订单存在性', async () => {
    const { repository, findWithProductByOrderNo } = fakeRepository()
    findWithProductByOrderNo.mockResolvedValue({
      order: {
        id: '0192f4c2-0000-7000-8000-0000000000aa',
        orderNo: 'TL20261214000001',
        userId: 'u2',
        productId: PRODUCT.id,
        amountCents: 1999,
        status: 'PENDING',
        expiredAt: new Date('2026-12-14T00:15:00.000Z'),
        paidAt: null,
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      },
      productNameKey: PRODUCT.nameKey,
    })
    const service = new OrdersService(
      repository,
      fakeProducts(PRODUCT),
      fakeOrderNo(async () => 'TL20261214000002'),
      fakeOrderJobs().orderJobs,
    )

    const error = await service
      .getOwnedOrder('u1', 'TL20261214000001')
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.OrderNotFound)
    expect((error as BusinessException).getStatus()).toBe(404)
  })
})

describe('OrdersService.getOwnedOrderDtoByOutTradeNo', () => {
  const FOUND: OrderWithProduct = {
    order: {
      id: '0192f4c2-0000-7000-8000-0000000000aa',
      orderNo: 'TL20261214000001',
      userId: 'u1',
      productId: PRODUCT.id,
      amountCents: 1999,
      status: 'PAID',
      expiredAt: new Date('2026-12-14T00:15:00.000Z'),
      paidAt: new Date('2026-12-14T00:01:00.000Z'),
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    },
    productNameKey: PRODUCT.nameKey,
  }

  it('按 out_trade_no 命中本人订单时返回订单 DTO', async () => {
    const { repository, findWithProductByOutTradeNo } = fakeRepository()
    findWithProductByOutTradeNo.mockResolvedValueOnce(FOUND)
    const service = new OrdersService(
      repository,
      fakeProducts(PRODUCT),
      fakeOrderNo(async () => 'TL20261214000002'),
      fakeOrderJobs().orderJobs,
    )

    const dto = await service.getOwnedOrderDtoByOutTradeNo('u1', 'PAY-EXTERNAL-1')

    expect(findWithProductByOutTradeNo).toHaveBeenCalledWith('PAY-EXTERNAL-1')
    expect(dto.orderNo).toBe('TL20261214000001')
    expect(dto.status).toBe('PAID')
  })

  it('未匹配到支付流水或命中他人订单时统一抛 ORDER_NOT_FOUND', async () => {
    const { repository, findWithProductByOutTradeNo } = fakeRepository()
    const service = new OrdersService(
      repository,
      fakeProducts(PRODUCT),
      fakeOrderNo(async () => 'TL20261214000002'),
      fakeOrderJobs().orderJobs,
    )

    await expect(service.getOwnedOrderDtoByOutTradeNo('u1', 'PAY-UNKNOWN')).rejects.toMatchObject({
      code: ErrorCode.OrderNotFound,
    })

    findWithProductByOutTradeNo.mockResolvedValueOnce({
      ...FOUND,
      order: { ...FOUND.order, userId: 'u2' },
    })
    await expect(
      service.getOwnedOrderDtoByOutTradeNo('u1', 'PAY-EXTERNAL-1'),
    ).rejects.toMatchObject({ code: ErrorCode.OrderNotFound })
  })
})
