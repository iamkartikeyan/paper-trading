import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    include: ['packages/matching-engine/__tests__/**/*.test.ts'],
    environment: 'node',
  },
  resolve: {
    alias: {
      '@engine': path.resolve(__dirname, 'packages/matching-engine/src'),
      '@server': path.resolve(__dirname, 'src/lib/server'),
      '@shared': path.resolve(__dirname, 'src/lib/shared'),
    },
  },
})
