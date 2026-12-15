import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    setupFiles: ['./test/setup.ts'],
    include: ['test/integration/**/*.integration.test.ts'],
    // 集成测试共用同一个真实数据库，串行执行避免测试之间互相加锁干扰
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
