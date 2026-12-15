import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    setupFiles: ['./test/setup.ts'],
    // 集成测试依赖真实 Postgres / Redis，由 test:integration 单独运行；
    // 覆盖排除项时默认项必须写回，否则 node_modules 里的用例会被误收集
    exclude: ['test/integration/**', '**/node_modules/**', '**/dist/**'],
  },
})
