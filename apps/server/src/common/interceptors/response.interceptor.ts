import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import { type ApiResponse, ErrorCode, MessageKey } from '@repo/shared'
import { map, type Observable } from 'rxjs'
import { resolveLanguage, translate } from '../i18n/translate.js'

/**
 * 成功响应统一包装为 ApiResponse，message 按请求头 Accept-Language 翻译。
 * 业务代码只需 return 原始数据，禁止自行拼装响应结构。
 */
@Injectable()
export class ResponseInterceptor implements NestInterceptor<unknown, ApiResponse<unknown>> {
  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<ApiResponse<unknown>> {
    const request = context.switchToHttp().getRequest<NodeRequest>()
    const lang = resolveLanguage(request.headers['accept-language'])

    return next.handle().pipe(
      map((data) => ({
        code: ErrorCode.Success,
        messageKey: MessageKey.Success,
        message: translate(MessageKey.Success, { lang }),
        data,
        timestamp: Date.now(),
      })),
    )
  }
}
