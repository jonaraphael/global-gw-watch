import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const output = '.artifacts/round-2';

async function ready(page: Page, path = '/', renderer = 'webgl2') {
  await page.goto(path);
  await expect(page.getByRole('region', { name: 'Coverage map.', exact: false })).toHaveAttribute('data-renderer', renderer);
  await page.waitForLoadState('networkidle');
}

async function checkMapContrast(page: Page) {
  const map = page.locator('.map-stage');
  const samples = await map.locator([
    '.map-readout', '.map-controls button', '.unwatched-basis span', '.unwatched-vintages summary',
    '.unwatched-legend strong', '.single-legend strong',
  ].join(',')).evaluateAll((elements) => {
    const channels = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    const luminance = (rgb: number[]) => rgb.slice(0, 3).reduce((value, channel, i) => {
      const srgb = channel / 255;
      return value + [0.2126, 0.7152, 0.0722][i] * (srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4);
    }, 0);
    return elements.filter((element) => element.getClientRects().length > 0).map((element) => {
      const style = getComputedStyle(element);
      const backing = element.closest('.map-readout, .map-controls button')!;
      const background = channels(getComputedStyle(backing).backgroundColor);
      const [dark, light] = [luminance(channels(style.color)), luminance(background)].sort((a, b) => a - b);
      return { label: element.textContent!.trim(), alpha: (background[3] ?? 1) * Number(style.opacity), ratio: (light + 0.05) / (dark + 0.05) };
    });
  });
  for (const { label, alpha, ratio } of samples) {
    expect(alpha, label).toBe(1);
    expect(ratio, label).toBeGreaterThanOrEqual(4.5);
  }
  const projection = await map.locator('.map-projection').boundingBox();
  const title = await map.locator('.map-header .eyebrow').boundingBox();
  const clipped = await map.locator('.map-header .map-readout').evaluateAll((elements) =>
    elements.filter((element) => element.scrollWidth > element.clientWidth).map((element) => element.textContent));
  expect(clipped).toEqual([]);
  if (title && projection) {
    expect(title.x + title.width).toBeLessThanOrEqual(projection.x);
    expect(projection.x + projection.width).toBeLessThanOrEqual((await map.boundingBox())!.width);
  }
  return Math.min(...samples.map(({ ratio }) => ratio)).toFixed(2);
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
    await mobile.getByRole('button', { name: 'Expand map panels' }).tap();
    await expect(mobile.locator('#map-probe .probe-list a').first()).toBeInViewport({ ratio: 1 });
    await mobile.screenshot({ path: `${output}/phone-probe.png` });
    await ready(mobile);
    await loadThumbnails(mobile);
    await fullScreenshot(mobile, `${output}/phone-full.png`);
  } finally {
    await touch.close();
  }
});

test('captures the round 4 views', async ({ browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(180_000);
  const output = '.artifacts/round-4';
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
      if (name === 'desktop') {
        await page.locator('.site-header').screenshot({ path: `${output}/desktop-scan-line.png` });
        await expect(page.locator('.nav-scan .scan-line')).toContainText('Last successful scan');
      }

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
      await expect(probe.locator('.probe-provenance')).toHaveText(/\d+ data-derived · \d+ approximate/);
      await capture('probe');
      const inactive = probe.locator('[data-group="inactive"]');
      await expect(inactive.locator('li', { has: page.locator('a[href="#/watch/greenhouse-gas"]') })).toContainText('Planned');
      await expect(inactive.locator('li', { has: page.locator('a[href="#/watch/water"]') })).toContainText('Paused since Nov 2026');
      await inactive.locator(':scope > summary').scrollIntoViewIfNeeded();
      await capture('probe-groups');

      await ready(page, '/#/map?lon=14&lat=50&y=2026&p=14,50');
      const hits = probe.locator('.probe-group[aria-labelledby="probe-watching"]');
      await expect(hits.locator('a[href="#/watch/nature"]')).toBeVisible();
      await expect(hits.locator('a[href="#/watch/forest"]')).toHaveCount(0);
      await capture('probe-50n-14e-2026');

      await ready(page, '/#/map?lon=25.125&lat=48.125&z=2&y=2026&m=unwatched');
      await expect(page.getByRole('radio', { name: 'All footprints' })).toBeChecked();
      await expect(page.locator('.unwatched-legend dd')).toContainText('Earth');
      await capture('unwatched-all');
      const vintages = page.locator('.unwatched-vintages:visible summary');
      await vintages.click();
      await capture('unwatched-vintages');
      await vintages.click();
      await page.getByRole('radio', { name: 'Data-derived only' }).check();
      await expect(page).toHaveURL(/m=unwatched-data/);
      await capture('unwatched-data');

      for (const id of ['water', 'dam', ...(name === 'desktop' ? ['fishing', 'mangrove'] : [])]) {
        await ready(page, `/#/watch/${id}`);
        const card = page.locator(`#watch-${id}`);
        await expect(card).toBeFocused();
        await card.locator('img').evaluate((image: HTMLImageElement) => image.decode().catch(() => {}));
        await capture(id);
        if (id === 'fishing') {
          const runBy = card.locator('.watch-fields > div', { has: page.getByText('Run by', { exact: true }) });
          const foundedBy = card.locator('.watch-fields > div', { has: page.getByText('Founded by', { exact: true }) });
          await expect(runBy).toContainText('Global Fishing Watch');
          await expect(foundedBy).toContainText('SkyTruth');
          await expect(runBy).not.toContainText('SkyTruth');
          await card.screenshot({ path: `${output}/desktop-fishing-founders.png` });
        } else if (id === 'dam') {
          const audit = card.locator('.name-audit');
          await expect(audit.locator('.audit-lead')).toContainText('41,145 barriers');
          await expect(audit).toContainText('91.5%');
          const auditBounds = (await audit.boundingBox())!;
          const lead = (await audit.locator('.audit-lead').boundingBox())!;
          const gauges = (await audit.locator('.audit-gauges').boundingBox())!;
          const basis = (await audit.locator('.audit-basis').last().boundingBox())!;
          expect(lead.width).toBe(auditBounds.width);
          expect(basis.width).toBe(auditBounds.width);
          expect(basis.y).toBeGreaterThan(gauges.y + gauges.height);
          await audit.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await capture('dam-audit');
        } else if (id === 'mangrove') {
          await expect(card.getByText('Extent · Annual', { exact: true })).toBeVisible();
          await expect(card.getByText('Loss alerts · Monthly', { exact: true })).toBeVisible();
          await expect(card.getByText('Loss alerts · 2026-06', { exact: true })).toBeVisible();
          await card.screenshot({ path: `${output}/desktop-mangrove-series.png` });
        }
      }

      if (name === 'desktop') {
        const who = page.locator('.chart', { has: page.getByRole('heading', { name: 'Who watches', exact: true }) });
        await expect(who).toContainText(/omits independent developers credited on \d+ Watches/);
        await expect(who.getByText('Independent developer', { exact: true })).toHaveCount(0);
        await who.screenshot({ path: `${output}/desktop-who-watches.png` });
        const cadence = page.locator('.chart', { has: page.getByRole('heading', { name: 'How watchful', exact: true }) });
        await cadence.getByText('View data table', { exact: true }).click();
        await expect(cadence.getByRole('row', { name: /Mangrove · Extent Annual.*2025/ })).toBeVisible();
        await expect(cadence.getByRole('row', { name: /Mangrove · Loss alerts Monthly.*2026-06/ })).toBeVisible();
        await cadence.screenshot({ path: `${output}/desktop-cadence-series.png` });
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

  for (const renderer of ['webgl2', 'flat']) {
    const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    try {
      if (renderer === 'flat') await context.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return type === 'webgl2' ? null : Reflect.apply(getContext, this, [type, ...args]);
        } as typeof getContext;
      });
      const page = await context.newPage();
      const bright = '/#/map?lon=106.74999&lat=10.2&z=8&y=2026';
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: width === 320 ? 667 : 844 });
        await ready(page, bright, renderer);
        await expect(page.locator('.map-coordinate')).toHaveText('8×');
        await expect(page.locator('.ramp span').first()).toHaveText('0');
        const density = await checkMapContrast(page);
        await page.screenshot({ path: `${output}/phone-${width}-${renderer}-8x.png` });
        await ready(page, bright + '&m=unwatched-data', renderer);
        await expect(page.getByRole('radio', { name: 'Data-derived only' })).toBeChecked();
        const unwatched = await checkMapContrast(page);
        await ready(page, bright + '&l=1', renderer);
        await expect(page.locator('.single-legend')).toContainText('Global Fishing Watch');
        const solo = await checkMapContrast(page);
        console.log(`${width}px ${renderer} at 8× — minimum contrast ratios: density ${density}:1, Unwatched ${unwatched}:1, solo ${solo}:1`);
      }
    } finally {
      await context.close();
    }
  }
});

test('captures the round 5 views', async ({ page, browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(120_000);
  const output = '.artifacts/round-5';
  await mkdir(output, { recursive: true });
  await ready(page);
  const firstRender = await page.evaluate(() => performance.getEntriesByType('resource')
    .map((entry) => entry as PerformanceResourceTiming)
    .filter((entry) => new URL(entry.name).pathname.startsWith('/data/'))
    .reduce((size, entry) => size + entry.encodedBodySize, 0));
  expect(firstRender).toBeGreaterThan(0);
  expect(firstRender).toBeLessThanOrEqual(3_000_000);
  console.log(`First-render data: ${firstRender} bytes`);

  const capture = (name: string) => page.screenshot({ path: `${output}/${name}.png` });
  const probe = page.locator('#map-probe');
  await expect(page.locator('.layer-heading')).toContainText(/selected · \d+ drawing in 2026/);
  await page.locator('.layers').screenshot({ path: `${output}/layer-panel.png` });

  await ready(page, '/#/map?lon=14&lat=50&y=2026&p=14,50');
  await expect(probe.getByRole('heading', { name: 'Czechia' })).toBeVisible();
  await expect(probe.getByText('Twice yearly (announced)', { exact: true })).toBeVisible();
  await capture('probe-50n-14e-2026');

  await ready(page, '/#/map?lon=26.63&lat=67.37&y=2026&p=26.63,67.37');
  await expect(probe.getByRole('heading', { name: 'Finland' })).toBeVisible();
  await expect(probe.locator('[aria-labelledby="probe-watching"] a[href="#/watch/cryosphere"]')).toBeVisible();
  await capture('probe-sodankyla-2026');

  for (const [mode, name] of [['unwatched', 'all'], ['unwatched-data', 'data']]) {
    await ready(page, `/#/map?lon=25.125&lat=48.125&z=2&y=2026&m=${mode}`);
    await expect(page.locator('.unwatched-legend dd')).toHaveText(/^Earth .* · Land .* · Ocean .*%$/);
    if (name === 'data') await expect(page.getByRole('checkbox', { name: /^Include blanket Watches/ })).toBeDisabled();
    await capture(`unwatched-${name}`);
  }

  await ready(page, '/#/map?lon=-114.74&lat=36.02&y=2026&p=-114.74,36.02');
  const dam = probe.locator('li', { has: page.locator('a[href="#/watch/dam"]') });
  await expect(dam.getByRole('link', { name: 'Open map →' })).toBeInViewport();
  await capture('probe-dam-open-map');

  await page.setViewportSize({ width: 1440, height: 1200 });
  for (const id of ['lake-2017', 'reef', 'renewables', 'dam']) {
    await ready(page, `/#/watch/${id}`);
    const card = page.locator(`#watch-${id}`);
    await expect(card).toBeFocused();
    await card.locator('img').evaluateAll((images: HTMLImageElement[]) => Promise.all(images.map((image) => image.decode().catch(() => {}))));
    await card.screenshot({ path: `${output}/card-${id}.png` });
  }

  const touch = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  try {
    const mobile = await touch.newPage();
    for (const [width, height] of [[320, 667], [390, 844], [820, 1180]]) {
      await mobile.setViewportSize({ width, height });
      await ready(mobile, '/#/map?y=2020');
      const timeline = mobile.locator('.time-bar');
      await expect(timeline.locator('.time-labels span')).toHaveCount(2);
      await expect(timeline.locator('.time-event')).toContainText('last verified');
      await timeline.screenshot({ path: `${output}/timeline-${width}.png` });
      if (width !== 320) continue;

      const scan = mobile.getByRole('link', { name: 'Scan status' });
      await expect(scan).toBeInViewport({ ratio: 1 });
      await mobile.locator('.site-header').screenshot({ path: `${output}/phone-header-320.png` });
      await scan.click();
      await expect(mobile.getByRole('heading', { name: 'Daily scan' })).toBeInViewport({ ratio: 1 });
      await mobile.screenshot({ path: `${output}/phone-scan-status-320.png` });
    }
  } finally {
    await touch.close();
  }
});

test('captures the round 6 views', async ({ page, browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(120_000);
  const output = '.artifacts/round-6';
  await mkdir(output, { recursive: true });
  const capture = (name: string) => page.screenshot({ path: `${output}/${name}.png` });
  const probe = page.locator('#map-probe');

  await ready(page);
  const firstRender = await page.evaluate(() => performance.getEntriesByType('resource')
    .map((entry) => entry as PerformanceResourceTiming)
    .filter((entry) => new URL(entry.name).pathname.startsWith('/data/'))
    .reduce((size, entry) => size + entry.encodedBodySize, 0));
  expect(firstRender).toBeGreaterThan(0);
  expect(firstRender).toBeLessThanOrEqual(3_000_000);
  console.log(`First-render data: ${firstRender} bytes`);

  await ready(page, '/#/map?lon=14&lat=50&z=3&y=2026&p=14,50');
  await expect(probe.getByRole('heading', { name: 'Czechia' })).toBeVisible();
  const natureRecipe = probe.locator('li', { has: page.locator('a[href="#/watch/nature"]') });
  await natureRecipe.locator('.probe-footprint summary').click();
  await expect(natureRecipe.locator('.probe-recipe')).toContainText('Copernicus');
  await page.mouse.move(800, 25);
  await capture('czechia-provenance');

  await page.getByRole('button', { name: 'Show only Pasture' }).click();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await expect(page.locator('.layer-heading')).toContainText(/\d+ footprints used in 2026/);
  await expect(page.locator('.unwatched-legend dd')).toHaveText(/^Earth /);
  await page.mouse.move(800, 25);
  await capture('unwatched-header');

  await ready(page, '/#/map?lon=14&lat=50&z=3&y=2025&p=14,50');
  await page.getByRole('checkbox', { name: 'Fishing layer' }).uncheck();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await page.getByRole('radio', { name: 'Data-derived only' }).check();
  const mapLink = page.getByRole('link', { name: 'Map', exact: true });
  const mapHash = await mapLink.getAttribute('href');
  const inactive = probe.locator('[data-group="inactive"]');
  await inactive.locator(':scope > summary').click();
  const nature = inactive.getByRole('link', { name: 'Nature', exact: true });
  await expect(nature).toBeVisible();
  await expect(page.locator('.unwatched-legend dd')).toHaveText(/^Earth /);
  await page.mouse.move(800, 25);
  await capture('card-round-trip-before');
  await page.getByRole('button', { name: 'Registry card for Fishing' }).click();
  await expect(page.locator('#watch-fishing')).toBeFocused();
  await mapLink.click();
  await nature.click();
  await expect(page.locator('#watch-nature')).toBeFocused();
  await mapLink.click();
  await expect(mapLink).toHaveAttribute('href', mapHash!);
  await expect(probe.getByRole('heading', { name: 'Czechia' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Data-derived only' })).toBeChecked();
  await expect(page.locator('.map-coordinate')).toHaveText('3×');
  await capture('card-round-trip-after');

  for (const [id, text] of [
    ['dam', /91\.5% of estimated .*storage/], ['renewables', /Last data release 2025-03/],
    ['flood', /last verified 2010/], ['mining-monash', /2022 · last verified 2024/],
  ] as const) {
    await ready(page, `/#/watch/${id}`);
    const card = page.locator(`#watch-${id}`);
    await expect(card).toBeFocused();
    await expect(card).toContainText(text);
    await card.locator('img').evaluateAll((images: HTMLImageElement[]) => Promise.all(images.map((image) => image.decode().catch(() => {}))));
    await card.screenshot({ path: `${output}/card-${id}.png` });
    if (id === 'dam') {
      const gauge = card.locator('.name-audit');
      await expect(gauge).toContainText(text);
      await gauge.screenshot({ path: `${output}/dam-gauge.png` });
    }
  }

  const attribution = page.locator('#method .attribution');
  const cryosphere = attribution.locator('li').filter({ hasText: 'Global Cryosphere Watch' });
  await expect(cryosphere.getByRole('link', { name: /Natural Earth/ })).toBeVisible();
  await expect(cryosphere.getByRole('link', { name: /OSCAR\/Surface/ })).toBeVisible();
  await attribution.screenshot({ path: `${output}/method-attribution.png` });

  const touch = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    viewport: { width: 320, height: 667 } });
  try {
    const phone = await touch.newPage();
    await ready(phone);
    const header = phone.locator('.site-header');
    await expect(header.getByRole('link', { name: /\d+ sightings? at last scan/ })).toBeInViewport({ ratio: 1 });
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await header.screenshot({ path: `${output}/phone-header-320.png` });
  } finally {
    await touch.close();
  }
});

test('captures the round 7 views', async ({ page, browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(120_000);
  const output = '.artifacts/round-7';
  await mkdir(output, { recursive: true });
  const capture = (name: string) => page.screenshot({ path: `${output}/${name}.png` });

  await ready(page);
  const firstRender = await page.evaluate(() => performance.getEntriesByType('resource')
    .map((entry) => entry as PerformanceResourceTiming)
    .filter((entry) => new URL(entry.name).pathname.startsWith('/data/'))
    .reduce((size, entry) => size + entry.encodedBodySize, 0));
  expect(firstRender).toBeGreaterThan(0);
  expect(firstRender).toBeLessThanOrEqual(3_000_000);
  console.log(`First-render data: ${firstRender} bytes`);
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'));
  await ready(page);
  await expect(page.locator('.census-date')).toHaveText(/^Census year 2026 · checked 2026-12-\d{2}$/);
  await capture('clock-2027');

  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  const legend = page.locator('.unwatched-legend');
  await expect(legend.locator('dd')).toHaveText(/^Earth /);
  await expect(legend).toContainText(/alone in grid cells spanning .*% of Earth/);
  await page.mouse.move(800, 25);
  await capture('unwatched-all');
  await legend.getByRole('radio', { name: 'Data-derived only' }).check();
  await expect(page.locator('#map-layers .mode-note').first()).toHaveText('Switches show data-derived footprints.');
  await page.mouse.move(800, 25);
  await capture('unwatched-data');
  await page.locator('#map-layers').screenshot({ path: `${output}/unwatched-layer-panel.png` });

  for (const id of ['fishing', 'dam', 'species', 'weather']) {
    await ready(page, `/#/watch/${id}`);
    const card = page.locator(`#watch-${id}`);
    await expect(card).toBeFocused();
    await expect(card.locator('.watch-name-evidence')).toContainText('Name as published');
    await expect(card.locator('.watch-dates')).toContainText('Operation documented');
    await card.locator('img').evaluateAll((images: HTMLImageElement[]) =>
      Promise.all(images.map((image) => image.decode().catch(() => {}))));
    await card.screenshot({ path: `${output}/card-${id}.png` });
  }

  await page.goto('/#scan-status');
  await expect(page.locator('.scan-ledger')).toHaveText(/\d+ domains reviewed: \d+ Watch(?:es)?, \d+ alias(?:es)?, \d+ candidates?, \d+ out of scope, \d+ parked, \d+ unreachable, \d+ pending\./);
  await expect(page.locator('.scan-limits')).toContainText(/apex/i);
  await capture('method-scan-ledger');

  await page.goto('/#registry');
  await page.getByRole('searchbox', { name: 'Search the registry' }).fill('zqxwvvxx');
  await expect(page.locator('#registry .results')).toContainText('No Watches match');
  await page.locator('.registry-controls').evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await capture('empty-search');

  await ready(page, '/#/watch/nope');
  await expect(page.locator('.watch-notice')).toBeInViewport();
  await capture('unknown-watch');

  await ready(page, '/#/map?lon=89.2&lat=21.9&z=3&p=89.2,21.9');
  await expect(page.locator('#map-probe h3')).toHaveText('Near Bangladesh');
  await capture('sundarbans-probe');

  const touch = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    viewport: { width: 320, height: 568 } });
  try {
    const phone = await touch.newPage();
    await ready(phone);
    const { wordmark, search } = await phone.evaluate(() => ({
      wordmark: document.querySelector('.brand .wordmark')!.getBoundingClientRect().right,
      search: document.querySelector('.nav-search')!.getBoundingClientRect().left,
    }));
    expect(search - wordmark).toBeGreaterThanOrEqual(8);
    await phone.screenshot({ path: `${output}/phone-320x568.png` });
    await phone.setViewportSize({ width: 320, height: 640 });
    const map = phone.locator('#map-surface');
    await map.tap();
    expect((await map.boundingBox())!.height).toBeGreaterThanOrEqual(320);
    await expect(phone.locator('#map-probe h3')).toBeInViewport();
    await phone.screenshot({ path: `${output}/phone-320x640-probe.png` });
  } finally {
    await touch.close();
  }
});

test('captures the round 8 views', async ({ page, browser, baseURL }) => {
  test.skip(process.env.GLOBALWATCH_SCREENSHOTS !== '1', 'review screenshot mode');
  test.setTimeout(120_000);
  const output = '.artifacts/round-8';
  await mkdir(output, { recursive: true });
  const capture = (target: Page, name: string) => target.screenshot({ path: `${output}/${name}.png` });
  const unwatched = './#/map?m=unwatched';
  const checkShares = (target: Page) => expect(target.locator('.unwatched-shares dd')).toHaveText(/^Earth .* · Land .* · Ocean .*%$/);
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  try {
    for (const height of [568, 640]) {
      for (const [mask, mode] of [['all', unwatched], ['data', `${unwatched}-data`]]) {
        const phone = await context.newPage();
        await phone.setViewportSize({ width: 320, height });
        await ready(phone, mode);
        await checkShares(phone);
        const name = `phone-320x${height}-unwatched-${mask}`;
        const vintages = phone.locator('.unwatched-sheet .unwatched-vintages');
        await expect(vintages).not.toHaveAttribute('open', '');
        await capture(phone, `${name}-vintages-closed`);
        await vintages.locator('summary').tap();
        await expect(vintages).toHaveAttribute('open', '');
        await vintages.locator('li').first().scrollIntoViewIfNeeded();
        await phone.evaluate(() => {
          const stage = document.querySelector('.map-stage')!.getBoundingClientRect();
          const header = document.querySelector('.site-header')!.getBoundingClientRect();
          window.scrollTo(0, window.scrollY + stage.top + stage.height / 2 - header.height - 36);
        });
        await expect(phone.getByRole('radio', { name: 'All footprints' })).toBeInViewport({ ratio: 1 });
        await expect(vintages.locator('li').first()).toBeInViewport({ ratio: 1 });
        await capture(phone, `${name}-vintages-open`);
        if (height === 640 && mask === 'all') {
          await phone.getByRole('button', { name: 'Expand map panels' }).tap();
          const layers = phone.getByRole('tabpanel', { name: 'Layers' });
          await layers.evaluate((element) => { element.scrollTop = 0; });
          await layers.screenshot({ path: `${output}/phone-layers-unwatched.png` });
        }
        await phone.close();
      }
    }
    const phone = await context.newPage();
    await phone.setViewportSize({ width: 320, height: 640 });
    await ready(phone, './');
    const globe = phone.locator('#map-surface');
    await globe.tap();
    const probe = phone.getByRole('tabpanel', { name: 'Probe' });
    await expect(probe.getByRole('heading', { name: 'Vietnam' })).toBeInViewport({ ratio: 1 });
    await expect(probe.locator('.probe-count')).toBeInViewport({ ratio: 1 });
    await capture(phone, 'phone-320x640-first-probe');
  } finally {
    await context.close();
  }

  await ready(page, unwatched);
  await checkShares(page);
  const legend = page.locator('.unwatched-legend');
  await legend.getByText('Footprint vintages', { exact: true }).click();
  await expect(legend.locator('.unwatched-vintages')).toHaveAttribute('open', '');
  await capture(page, 'desktop-unwatched-vintages-open');

  await ready(page, './#/watch/mangrove');
  const header = page.locator('#watch-mangrove .watch-heading');
  await expect(header.locator('.watch-series-dates')).toHaveText('Extent through 2025 · Loss alerts through Jun 2026');
  await header.screenshot({ path: `${output}/mangrove-card-header.png` });

  const method = page.locator('.method-unwatched');
  await expect(method).toContainText('Grid-cell area with no mapped footprint');
  await method.screenshot({ path: `${output}/method-coverage.png` });
});
