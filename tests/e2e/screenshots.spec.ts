import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const output = '.artifacts/round-2';

async function ready(page: Page, path = '/') {
  await page.goto(path);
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

test('captures the round 3 views', async ({ browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(180_000);
  const output = '.artifacts/round-3';
  await mkdir(output, { recursive: true });
  const views = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'tablet', width: 820, height: 1180 },
    { name: 'phone', width: 390, height: 844 },
  ];
  for (const { name, width, height } of views) {
    const touch = name !== 'desktop';
    const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      const capture = (view: string) => page.screenshot({ path: `${output}/${name}-${view}.png` });
      await ready(page);
      await capture('first-viewport');

      const slider = page.getByRole('slider', { name: 'Watch operating year' });
      const latest = await slider.inputValue();
      const track = (await slider.boundingBox())!;
      const x = track.x + track.width / 3, y = track.y + track.height / 2;
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect(slider).not.toHaveValue(latest);
      await capture('timeline');

      await ready(page, '/#/map?lon=106.74999&lat=10.2&z=1&y=2026&p=106.74999,10.2');
      const probe = page.locator('#map-probe');
      await expect(probe.locator('h3')).toHaveText('Vietnam');
      await capture('probe');
      const unknown = probe.locator('[data-group="unknown"]');
      const inactive = probe.locator('[data-group="inactive"]');
      await expect(unknown.locator('li', { has: page.locator('a[href="#/watch/greenhouse-gas"]') })).toContainText('Planned');
      await expect(inactive.locator('li', { has: page.locator('a[href="#/watch/water"]') })).toContainText('Paused since Nov 2026');
      await inactive.locator('summary').scrollIntoViewIfNeeded();
      await capture('probe-groups');

      await ready(page, '/#/map?m=unwatched');
      await expect(page.locator('.unwatched-legend dd')).toHaveCount(2);
      await capture('unwatched');
      await page.getByText('Footprint vintages', { exact: true }).click();
      await capture('unwatched-vintages');

      for (const id of ['water', 'dam']) {
        await ready(page, `/#/watch/${id}`);
        const card = page.locator(`#watch-${id}`);
        await expect(card).toBeFocused();
        await card.locator('img').evaluate((image: HTMLImageElement) => image.decode().catch(() => {}));
        await capture(id);
        if (id === 'dam') {
          const audit = card.locator('.name-audit');
          await expect(audit).toContainText('91.5%');
          await audit.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await capture('dam-audit');
        }
      }

      if (name === 'phone') {
        await page.setViewportSize({ width: 320, height: 667 });
        await ready(page);
        const wildcard = page.locator('.brand .wordmark > span');
        await expect(wildcard).toHaveText('*');
        expect((await wildcard.boundingBox())!.width).toBeGreaterThanOrEqual(7);
        await page.locator('.site-header').screenshot({ path: `${output}/phone-header-320.png` });
      }
    } finally {
      await context.close();
    }
  }
});
