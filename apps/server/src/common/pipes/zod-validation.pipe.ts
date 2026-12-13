import { Injectable, type PipeTransform } from '@nestjs/common'
import type { z } from 'zod'
import { ValidationException } from '../exceptions/validation.exception.js'

/**
 * 基于 zod 的按参数校验管道：用 safeParse 拿到含稳定 code 的 ZodIssue，
 * 失败抛 ValidationException，由全局异常过滤器翻译后输出 data.issues。
 *
 * 用法：@Body(new ZodValidationPipe(createUserSchema)) / @Query(new ZodValidationPipe(querySchema))
 */
@Injectable()
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value)
    if (!result.success) {
      throw new ValidationException(result.error.issues)
    }
    return result.data
  }
}
