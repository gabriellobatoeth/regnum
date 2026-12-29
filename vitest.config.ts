import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = {
  '@regnum/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
  '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)),
};

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'shared', include: ['packages/shared/test/**/*.test.ts'] } },
      { resolve: { alias }, test: { name: 'server', include: ['apps/server/test/**/*.test.ts'], testTimeout: 15_000 } },
      { resolve: { alias }, test: { name: 'web', include: ['apps/web/test/**/*.test.ts'] } },
    ],
  },
});
