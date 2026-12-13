import { HttpException, HttpStatus } from '@nestjs/common'
import type { ErrorCode } from '@repo/shared'

/**
 * 业务异常：携带标准业务错误码与 i18n 翻译 Key，由全局异常过滤器统一翻译并包装。
 * Service 层禁止直接抛带硬编码文案的 HttpException。
 */
export class BusinessException extends HttpException {
  readonly code: ErrorCode
  readonly messageKey: string
  readonly params?: Record<string, string | number>

  constructor(
    code: ErrorCode,
    messageKey: string,
    params?: Record<string, string | number>,
    httpStatus: HttpStatus = HttpStatus.BAD_REQUEST,
  ) {
    super(messageKey, httpStatus)
    this.code = code
    this.messageKey = messageKey
    this.params = params
  }
}
