import 'reflect-metadata'
// 必须先于 app.module 执行：env.ts 在模块加载时即校验 process.env
import './config/load-env.js'
import { NestFactory } from '@nestjs/core'
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node'
import { AppModule } from './app.module.js'
import { REQUEST_ID_HEADER } from './common/middleware/request-id.middleware.js'
import { env } from './config/env.js'

async function bootstrap(): Promise<void> {
  // Nest v12.3+ 推荐 NodeAdapter：直接跑在 node:http 上，请求/响应仍兼容 Express 风格 API
  const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter())

  app.setGlobalPrefix('api')
  // 跨域来源来自 CORS_ORIGINS；留空时开发放行所有、生产默认关闭
  app.enableCors({
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : env.NODE_ENV !== 'production',
    credentials: true,
    exposedHeaders: [REQUEST_ID_HEADER],
    allowedHeaders: ['Content-Type', 'Authorization', REQUEST_ID_HEADER],
  })
  app.enableShutdownHooks()

  await app.listen(env.PORT)
}

void bootstrap()
