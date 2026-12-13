import { ErrorCode, MessageKey } from '@repo/shared'
import { BusinessException } from './business.exception.js'

type PathSegmentLike = PropertyKey | { readonly key: PropertyKey }

/**
 * 校验 issue 的最小结构。ZodValidationPipe 传入的 ZodIssue 提供稳定的 `code`，
 * 据此映射为可翻译的 messageKey；未知 code 回退为通用校验文案。
 */
export interface RawValidationIssue {
  readonly message: string
  readonly path?: ReadonlyArray<PathSegmentLike>
  readonly code?: string
}

/** 校验错误的内部表示（不含翻译后的文案，由异常过滤器按语言生成）。 */
export interface ValidationIssueDetail {
  readonly path: string[]
  readonly messageKey: string
}

/** zod issue.code -> i18n messageKey。未知 code 回退为通用校验文案。 */
const CODE_TO_MESSAGE_KEY: Record<string, string> = {
  invalid_type: 'validation.invalid_type',
  too_small: 'validation.too_small',
  too_big: 'validation.too_big',
  invalid_format: 'validation.invalid_format',
  not_multiple_of: 'validation.not_multiple_of',
  unrecognized_keys: 'validation.unrecognized_keys',
  invalid_union: 'validation.invalid_union',
  invalid_key: 'validation.invalid_key',
  invalid_element: 'validation.invalid_element',
  custom: 'validation.custom',
}

function normalizePath(path?: ReadonlyArray<PathSegmentLike>): string[] {
  return (path ?? []).map((segment) => String(typeof segment === 'object' ? segment.key : segment))
}

/**
 * 校验异常：承接 Standard Schema 的原始 issues，映射为结构化且带 messageKey 的明细。
 * 明细最终由全局异常过滤器放进响应的 data.issues，并按 Accept-Language 翻译。
 */
export class ValidationException extends BusinessException {
  readonly issues: readonly ValidationIssueDetail[]

  constructor(rawIssues: readonly RawValidationIssue[]) {
    super(ErrorCode.ValidationError, MessageKey.ValidationError)
    this.issues = rawIssues.map((issue) => ({
      path: normalizePath(issue.path),
      messageKey: CODE_TO_MESSAGE_KEY[issue.code ?? ''] ?? MessageKey.ValidationError,
    }))
  }
}
