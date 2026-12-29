import { defineConfig, devices } from '@playwright/test';

// CHROMIUM_PATH aponta para um navegador já instalado; sem ela, vale o `npx playwright install chromium`.
const executablePath = process.env.CHROMIUM_PATH || undefined;

const FLAT = ['--disable-gpu', '--disable-software-rasterizer', '--disable-webgl', '--disable-3d-apis'];

/** Dois modos: `mesa` roda sem GPU (o app cai no tabuleiro 2D), rápido e exato; `salao` exercita o 3D real via SwiftShader. */
export default defineConfig({
  testDir: './e2e', outputDir: './test-results', fullyParallel: true, forbidOnly: !!process.env.CI,
  timeout: 60_000, expect: { timeout: 8_000 }, workers: Number(process.env.WORKERS) || 3,
  reporter: [['list'], ['json', { outputFile: `${process.env.REPORT ? 'docs/testes' : 'test-results'}/${process.env.REPORT || 'e2e'}.json` }]],
  use: { baseURL: 'http://localhost:8091', locale: 'pt-BR', trace: 'off', screenshot: 'only-on-failure' },
  projects: [
    { name: 'mesa', testMatch: /mesa\..*\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 760 }, launchOptions: { executablePath, args: FLAT } } },
    { name: 'publicado', testMatch: /publicado\.spec\.ts/, use: { ...devices['Desktop Chrome'], proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined, viewport: { width: 1280, height: 760 }, launchOptions: { executablePath, args: FLAT } } },
    { name: 'salao', testMatch: /salao\.spec\.ts/, timeout: 150_000, use: { ...devices['Desktop Chrome'], viewport: { width: 960, height: 600 }, launchOptions: { executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } } },
  ],
  webServer: process.env.REGNUM_URL ? undefined : {
    command: 'node apps/server/dist/index.js', port: 8091, reuseExistingServer: false,
    env: { PORT: '8091', SQLITE_PATH: './test-results/e2e.db', START_DELAY_MS: '700', CREATE_PER_MINUTE: '1000', JOIN_PER_MINUTE: '1000', ABANDON_GRACE_PERCENT: '5', LOG_LEVEL: 'warn' },
  },
});
