import 'reflect-metadata'
// 必须先于 app.module 执行：env.ts 在模块加载时即校验 process.env
import './config/load-env.js'
import { NestFactory } from '@nestjs/core'
import {
  type NestNodeApplication,
  NodeAdapter,
  type NodeRequest,
  type NodeResponse,
} from '@nestjs/platform-node'
import { toNodeHandler } from 'better-auth/node'
import { AppModule } from './app.module.js'
import { recordAccessLog } from './common/middleware/access-log.middleware.js'
import { jsonBodyMiddleware } from './common/middleware/json-body.middleware.js'
import { ensureRequestId, REQUEST_ID_HEADER } from './common/middleware/request-id.middleware.js'
import { applySecurityHeaders } from './common/middleware/security-headers.middleware.js'
import { env } from './config/env.js'
import { auth } from './modules/auth/auth.js'

async function bootstrap(): Promise<void> {
  // bodyParser: false —— /api/auth/* 由 Better Auth 自行解析请求体，
  // 其余路径交由下方 jsonBodyMiddleware 处理
  const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
    bodyParser: false,
  })

  app.setGlobalPrefix('api')
  // 跨域来源来自 CORS_ORIGINS；留空时开发放行所有、生产默认关闭
  app.enableCors({
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : env.NODE_ENV !== 'production',
    credentials: true,
    exposedHeaders: [REQUEST_ID_HEADER],
    allowedHeaders: ['Content-Type', 'Authorization', REQUEST_ID_HEADER],
  })
  app.enableShutdownHooks()

  // NodeAdapter 的 app.use(path, handler) 会像 Express 一样剥离挂载前缀，
  // 而 Better Auth 需要完整的 /api/auth 路径来匹配默认 basePath，故按路径显式分派。
  // 该分派先于 Nest 路由，需手动补齐 requestId、安全头与访问日志。
  const authHandler = toNodeHandler(auth)
  app.use((req: NodeRequest, res: NodeResponse, next: (err?: unknown) => void) => {
    if (!req.url?.startsWith('/api/auth')) {
      next()
      return
    }
    ensureRequestId(req, res)
    applySecurityHeaders(res)
    recordAccessLog(req, res)
    void authHandler(req, res).catch(next)
  })

  app.use(jsonBodyMiddleware)

  await app.listen(env.PORT)
}

void bootstrap()
