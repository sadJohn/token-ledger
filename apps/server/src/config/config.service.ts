import { Injectable } from '@nestjs/common'
import { type Env, env } from './env.js'

/**
 * 类型化配置服务：包装已校验的 env，业务通过构造函数注入使用，避免到处读 process.env。
 * env 在模块加载时即完成 zod 校验，非法配置会在启动阶段直接抛错。
 */
@Injectable()
export class ConfigService {
  private readonly config: Env = env

  get<K extends keyof Env>(key: K): Env[K] {
    return this.config[key]
  }

  get isProduction(): boolean {
    return this.config.NODE_ENV === 'production'
  }
}
