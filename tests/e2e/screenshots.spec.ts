import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const output = '.artifacts/round-2';

async function ready(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Coverage map.', exact: false })).toHaveAttribute('data-renderer', 'webgl2');
  await page.waitForLoadState('networkidle');
}

async function loadThumbnails(page: Page) {
  await page.evaluate(async () => {
    const images = [...document.images];
    for (const image of images) image.loading = 'eager';
    await Promise.all(images.map((image) => image.decode().catch(() => {})));
  });
}

async function fullScreenshot(page: Page, path: string) {
  // Capture viewport-sized slices so the result fits Chromium's compositor limits.
  await page.locator('.site-header').evaluate((header) => { header.style.position = 'relative'; });
  const { width, height, viewport } = await page.evaluate(() => ({
    width: window.innerWidth, height: document.documentElement.scrollHeight, viewport: window.innerHeight,
  }));
  const tiles: { image: string; y: number; crop: number; rows: number }[] = [];
  for (let y = 0; y < height; y += viewport) {
    const actual = await page.evaluate(async (top) => {
      window.scrollTo(0, top);
      await new Promise(requestAnimationFrame);
      return Math.round(window.scrollY);
    }, y);
    const screenshot = await page.screenshot({ scale: 'css' });
    tiles.push({ image: screenshot.toString('base64'), y, crop: y - actual, rows: Math.min(viewport, height - y) });
  }
  const composite = await page.context().newPage();
  try {
    const png = await composite.evaluate(async ({ tiles, width, height }) => {
      const surface = document.createElement('canvas');
      surface.width = width;
      surface.height = height;
      const context = surface.getContext('2d')!;
      for (const tile of tiles) {
        const image = new Image();
        image.src = 'data:image/png;base64,' + tile.image;
        await image.decode();
        context.drawImage(image, 0, tile.crop, width, tile.rows, 0, tile.y, width, tile.rows);
      }
      return surface.toDataURL('image/png').split(',')[1];
    }, { tiles, width, height });
    if (!png) throw new Error('Chromium could not encode the full page capture.');
    await writeFile(path, Buffer.from(png, 'base64'));
  } finally {
    await composite.close();
  }
}

test('captures the round 2 views', async ({ page, browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(180_000);
  await mkdir(output, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  const firstRender = await page.evaluate(() => performance.getEntriesByType('resource')
    .map((entry) => entry as PerformanceResourceTiming)
    .filter((entry) => new URL(entry.name).pathname.startsWith('/data/'))
    .map((entry) => [new URL(entry.name).pathname, entry.encodedBodySize] as const));
  expect(firstRender.some(([path, bytes]) => path.endsWith('coverage.u32.gz') && bytes > 0)).toBe(true);
  const dataBytes = firstRender.reduce((sum, [, bytes]) => sum + bytes, 0);
  expect(dataBytes).toBeLessThanOrEqual(3_000_000);
  console.log(`First-render data: ${dataBytes} bytes across ${firstRender.length} requests`);
  console.log(firstRender.map(([path, bytes]) => `${path} ${bytes}`).join('\n'));
  await page.screenshot({ path: `${output}/desktop-first-viewport.png` });
  await page.getByRole('region', { name: 'Coverage map.', exact: false }).click();
  await expect(page.locator('#map-probe')).toContainText('Vietnam');
  await page.screenshot({ path: `${output}/desktop-probe.png` });
  await ready(page);
  const solo = await page.locator('#watch-mangrove').count() ? 'Mangrove' : 'Tidal';
  await page.getByRole('button', { name: `Show only ${solo}`, exact: true }).click();
  await page.mouse.move(800, 25);
  await expect(page.locator('.single-legend')).toContainText(solo);
  await page.screenshot({ path: `${output}/desktop-solo.png` });
  await ready(page);
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await expect(page.locator('.unwatched-legend')).toContainText('Ocean');
  await page.mouse.move(800, 25);
  await page.screenshot({ path: `${output}/desktop-unwatched.png` });
  await ready(page);
  await loadThumbnails(page);
  await fullScreenshot(page, `${output}/desktop-full.png`);

  const touch = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    viewport: { width: 820, height: 1180 } });
  try {
    const mobile = await touch.newPage();
    await ready(mobile);
    const tabletColumns = await mobile.locator('.registry-grid').evaluate((grid) => getComputedStyle(grid).gridTemplateColumns);
    expect(tabletColumns.trim().split(/\s+/)).toHaveLength(1);
    await mobile.screenshot({ path: `${output}/tablet-first-viewport.png` });
    await mobile.setViewportSize({ width: 390, height: 844 });
    await ready(mobile);
    await mobile.screenshot({ path: `${output}/phone-first-viewport.png` });
    await mobile.getByRole('region', { name: 'Coverage map.', exact: false }).tap();
    await expect(mobile.locator('#map-probe .probe-list a').first()).toBeInViewport({ ratio: 1 });
    await mobile.screenshot({ path: `${output}/phone-probe.png` });
    await ready(mobile);
    await loadThumbnails(mobile);
    await fullScreenshot(mobile, `${output}/phone-full.png`);
  } finally {
    await touch.close();
  }
});
