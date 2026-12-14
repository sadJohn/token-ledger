import { Controller, Get } from '@nestjs/common'
import type { ProductDto } from '@repo/shared'
import { ProductsService } from './products.service.js'

/** 商品目录：公开接口，不挂 SessionGuard；响应信封由全局拦截器补。 */
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  async list(): Promise<ProductDto[]> {
    return this.productsService.listActive()
  }
}
