import { defineConfig } from '@playwright/test';

const port = 4173;
const address = `http://127.0.0.1:${port}`;
const previewBuild = '.artifacts/playwright-dist';
const perf = process.env.GLOBALWATCH_PERF === '1';
const executablePath = process.env.GLOBALWATCH_CHROMIUM;

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: perf ? [] : '**/perf.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: address,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    channel: perf && !executablePath ? 'chromium' : undefined,
    trace: 'retain-on-failure',
    launchOptions: {
      args: perf ? ['--use-gl=angle', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])]
        : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      executablePath,
    },
  },
  webServer: {
    command: `npm run build -- --outDir ${previewBuild} && npx vite preview --outDir ${previewBuild} --host 127.0.0.1 --port ${port} --strictPort`,
    env: { BASE_PATH: '/' },
    url: address,
    timeout: 90_000,
  },
});
