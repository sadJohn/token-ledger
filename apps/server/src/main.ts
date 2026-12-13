import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node'
import { AppModule } from './app.module'
import { REQUEST_ID_HEADER } from './common/middleware/request-id.middleware'
import { env } from './config/env'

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
