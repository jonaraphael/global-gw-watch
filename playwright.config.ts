import { defineConfig } from '@playwright/test';

const port = 4173;
const address = `http://127.0.0.1:${port}`;
const existingBuild = process.env.GLOBALWATCH_PREVIEW_DIST;
const previewBuild = existingBuild ?? '.artifacts/playwright-dist';
const base = existingBuild ? process.env.BASE_PATH || '/' : '/';
const baseURL = address + base;
const preview = `npx vite preview --outDir "$GLOBALWATCH_E2E_OUTPUT" --host 127.0.0.1 --port ${port} --strictPort`;
const perf = process.env.GLOBALWATCH_PERF === '1';
const executablePath = process.env.GLOBALWATCH_CHROMIUM;

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: perf ? [] : '**/perf.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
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
    command: existingBuild ? preview : `npm run build -- --outDir "$GLOBALWATCH_E2E_OUTPUT" && ${preview}`,
    env: { BASE_PATH: base, GLOBALWATCH_E2E_OUTPUT: previewBuild },
    url: baseURL,
    timeout: 90_000,
  },
});
