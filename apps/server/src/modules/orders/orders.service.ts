import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import { type CreateOrderInput, ErrorCode, MessageKey, type OrderDto } from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { OrderNoService } from '../order-no/order-no.service.js'
import { ProductsService } from '../products/products.service.js'
import { OrderJobsService } from './jobs/order-jobs.service.js'
import type { OrderWithProduct } from './orders.repository.js'
import { OrdersRepository } from './orders.repository.js'

/** 订单有效期：15 分钟，与 orders.expiredAt 的数据库默认值保持一致。 */
const ORDER_TTL_MS = 15 * 60 * 1000

/** 只透出订单中心所需字段，不向前端暴露主键、userId 与 updatedAt。 */
export function toOrderDto({ order, productNameKey }: OrderWithProduct): OrderDto {
  return {
    orderNo: order.orderNo,
    productId: order.productId,
    productNameKey,
    amountCents: order.amountCents,
    status: order.status,
    expiredAt: order.expiredAt.toISOString(),
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
  }
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name)

  constructor(
    private readonly repository: OrdersRepository,
    private readonly productsService: ProductsService,
    private readonly orderNoService: OrderNoService,
    private readonly orderJobs: OrderJobsService,
  ) {}

  /** 下单顺序固定：先校验商品 → 再取单号 → 最后落库，保证单号失败时不留残缺订单。 */
  async create(userId: string, input: CreateOrderInput): Promise<OrderDto> {
    const product = await this.productsService.findActiveById(input.productId)
    if (!product) {
      throw new BusinessException(
        ErrorCode.ProductNotFound,
        MessageKey.ProductNotFound,
        undefined,
        HttpStatus.NOT_FOUND,
      )
    }

    // 单号失败（ORDER_NO_UNAVAILABLE）直接向上抛，绝不写入无单号的订单
    const orderNo = await this.orderNoService.next('TL')

    const row = await this.repository.insert({
      id: uuidv7(),
      orderNo,
      userId,
      productId: product.id,
      amountCents: product.priceCents,
      status: 'PENDING',
      expiredAt: new Date(Date.now() + ORDER_TTL_MS),
    })

    try {
      await this.orderJobs.enqueueOrderJobs(orderNo, row.expiredAt)
    } catch (cause) {
      // 订单已落库，投递失败不能回滚下单；Webhook 与人工查单仍可兜底
      this.logger.error(
        `订单 ${orderNo} 延时任务投递失败: ${cause instanceof Error ? cause.message : String(cause)}`,
      )
    }

    return toOrderDto({ order: row, productNameKey: product.nameKey })
  }

  /** 他人订单一律按「不存在」处理，避免通过错误码泄露订单归属。 */
  private ensureOwned(found: OrderWithProduct | null, userId: string): OrderWithProduct {
    if (!found || found.order.userId !== userId) {
      throw new BusinessException(
        ErrorCode.OrderNotFound,
        MessageKey.OrderNotFound,
        undefined,
        HttpStatus.NOT_FOUND,
      )
    }

    return found
  }

  async getOwnedOrder(userId: string, orderNo: string): Promise<OrderWithProduct> {
    return this.ensureOwned(await this.repository.findWithProductByOrderNo(orderNo), userId)
  }

  /** 结果页回跳只带 out_trade_no，先经支付流水映射到订单，再做归属校验。 */
  async getOwnedOrderDtoByOutTradeNo(userId: string, outTradeNo: string): Promise<OrderDto> {
    return toOrderDto(
      this.ensureOwned(await this.repository.findWithProductByOutTradeNo(outTradeNo), userId),
    )
  }

  /** HTTP 出网形态：控制器只拿到 DTO，实体（userId、主键）不会被直接序列化出去。 */
  async getOwnedOrderDto(userId: string, orderNo: string): Promise<OrderDto> {
    return toOrderDto(await this.getOwnedOrder(userId, orderNo))
  }
}
