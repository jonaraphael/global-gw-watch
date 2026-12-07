import { mkdir, writeFile } from 'node:fs/promises';
import { arch, cpus, release } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Page } from '@playwright/test';

const duration = 3000;
const viewport = { width: 1440, height: 900 };
const output = '.artifacts/round-7';
const rendererChoice = ['webgl2', 'flat'] as const;
const throttleRates = [1, 4, 6];
type MeasuredWindow = Window & { dragFrames?: Promise<number[]> };

function percentile(sorted: number[], quantile: number) {
  return sorted[Math.ceil(sorted.length * quantile) - 1];
}

function rounded(number: number) {
  return Number(number.toFixed(2));
}

async function measureDrag(page: Page) {
  const surface = page.locator('#map-surface');
  const box = (await surface.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await surface.evaluate((element, runFor) => {
    (window as MeasuredWindow).dragFrames = new Promise((resolve) => {
      element.addEventListener('pointermove', () => {
        const intervals: number[] = [];
        const tick = (start: number, previous: number) => (now: number) => {
          intervals.push(now - previous);
          if (now - start >= runFor) resolve(intervals);
          else requestAnimationFrame(tick(start, now));
        };
        requestAnimationFrame((start) => requestAnimationFrame(tick(start, start)));
      }, { once: true, capture: true });
    });
  }, duration);

  // Use wall time for the pointer path so a slow renderer never gets a shorter drag.
  const start = performance.now();
  for (let elapsed = 0; elapsed <= duration; elapsed = performance.now() - start) {
    const phase = elapsed / duration;
    await page.mouse.move(x - 7 - 165 * phase + 32 * Math.sin(phase * 2 * Math.PI),
      y + 23 * Math.sin(phase * 3 * Math.PI));
    await delay(8);
  }
  const intervals = await page.evaluate(() => (window as MeasuredWindow).dragFrames!);
  await page.mouse.up();
  const frames = [...intervals].sort((a, b) => a - b);
  expect(frames.length).toBeGreaterThan(30);
  await expect(page).not.toHaveURL(/lon=-98(?:\.0+)?&/);
  return {
    intervals,
    fps: rounded(frames.length * 1000 / frames.reduce((sum, ms) => sum + ms, 0)),
    p50_ms: rounded(percentile(frames, 0.50)),
    p95_ms: rounded(percentile(frames, 0.95)),
    // Ignore binary rounding around the timer's 16.7 ms reading.
    over_16_7_pct: rounded(100 * frames.filter((ms) => rounded(ms) > 16.7).length / frames.length),
    missed_vsync_pct: rounded(100 * frames.filter((ms) => ms > 25).length / frames.length),
  };
}

test('measures globe drag frame intervals at 1440×900', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const results = [];
  let gpuRenderer = '';
  let zoomSiteAssets: string[] = [];
  for (const renderer of rendererChoice) {
    const context = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    try {
      if (renderer === 'flat') await context.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return type === 'webgl2' ? null : Reflect.apply(getContext, this, [type, ...args]);
        } as typeof getContext;
      });
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      const siteAssets = new Set<string>();
      page.on('response', (response) => {
        const path = new URL(response.url()).pathname;
        if (response.ok() && path.includes('/data/sites/')) siteAssets.add(path);
      });
      for (const zoom of [1, 3]) {
        const path = `/#/map?lon=-98&lat=38&z=${zoom}`;
        await page.goto(path);
        await expect(page.locator('#map-surface')).toHaveAttribute('data-renderer', renderer);
        await expect(page.locator('.map-coordinate')).toHaveText(`${zoom}×`);
        await page.waitForLoadState('networkidle');
        if (zoom === 3) {
          await expect.poll(() => [...siteAssets]).toContain('/data/sites/dam.json');
          zoomSiteAssets = [...siteAssets].sort();
        }
        if (renderer === 'webgl2' && zoom === 1) {
          gpuRenderer = await page.locator('#map-surface canvas').first().evaluate((canvas: HTMLCanvasElement) => {
            const gl = canvas.getContext('webgl2');
            const info = gl?.getExtension('WEBGL_debug_renderer_info');
            return info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
          });
          expect(gpuRenderer).toBeTruthy();
          expect(gpuRenderer).not.toMatch(/SwiftShader|llvmpipe|software/i);
        }
        for (const throttle of throttleRates) {
          if (throttle !== 1) await page.goto(path);
          await session.send('Emulation.setCPUThrottlingRate', { rate: throttle });
          const measurement = await measureDrag(page);
          await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
          results.push({ renderer, zoom, throttle, ...measurement });
        }
      }
    } finally {
      await context.close();
    }
  }
  const environment = { cpu: cpus()[0]?.model, arch: arch(), system: release(), chromium: browser.version(), gpuRenderer, viewport };
  console.log(environment);
  console.log('Site assets at 3×:', zoomSiteAssets.join(', '));
  console.table(results.map(({ intervals, ...result }) => ({ ...result, frames: intervals.length })));
  await mkdir(output, { recursive: true });
  await writeFile(`${output}/drag-performance.json`, JSON.stringify({ environment, zoomSiteAssets, results }, null, 2) + '\n');
});
