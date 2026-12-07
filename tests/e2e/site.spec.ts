import { expect, test, type Page } from '@playwright/test';

const map = (page: Page) => page.getByRole('region', { name: 'Coverage map.', exact: false });
const probe = (page: Page) => page.locator('#map-probe');

async function ready(page: Page) {
  await page.goto('/');
  await expect(map(page)).toHaveAttribute('data-renderer', 'webgl2');
  await page.waitForLoadState('networkidle');
}

test('probes the WebGL globe, changes layers and year, and opens a registry card', async ({ page, context }) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()); });
  page.on('request', (request) => {
    if (new URL(request.url()).hostname !== '127.0.0.1') failures.push(request.url());
  });
  page.on('requestfailed', (request) => { failures.push(request.url()); });
  page.on('response', (response) => { if (response.status() >= 400) failures.push(response.url()); });
  await page.goto('/');
  await expect(page).toHaveTitle('Global * Watch');
  await expect(map(page)).toHaveAttribute('data-renderer', 'webgl2');
  await expect(probe(page)).toContainText('Click the globe to see who is watching.');
  await map(page).click();
  await expect(probe(page)).toContainText('Cells are 0.25°');
  await expect(probe(page).getByRole('heading', { name: 'Vietnam', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/p=106\.7000%2C10\.2000/);
  await expect(probe(page).locator('.probe-count')).toBeVisible();
  const count = await probe(page).locator('.probe-count').innerText();
  const toggle = page.locator('#map-layers input[aria-label$=" layer"]').first();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  await expect(probe(page).locator('.probe-count')).toHaveText(count);

  const year = page.getByRole('slider', { name: 'Observation year' });
  const latest = await year.inputValue();
  await year.press('Home');
  expect(Number(await year.inputValue())).toBeLessThan(Number(latest));
  await expect(page).toHaveURL(new RegExp(`y=${await year.inputValue()}`));
  const shared = page.url();
  await page.goto(shared);
  await expect(probe(page)).toContainText('Vietnam');
  await expect(year).toHaveValue(new URLSearchParams(new URL(shared).hash.slice('#/map?'.length)).get('y')!);
  await expect(toggle).not.toBeChecked();

  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await expect(page.locator('.unwatched-legend')).toContainText('Earth');
  await expect(page.locator('.unwatched-legend')).toContainText('Ocean');
  const card = page.getByRole('button', { name: /^Registry card for/ }).first();
  await card.click();
  await expect(page).toHaveURL(/#\/watch\//);
  await expect(page.locator('.watch-card:focus')).toBeInViewport();
  const cardPage = await context.newPage();
  await cardPage.goto(page.url());
  await expect(cardPage.locator('.watch-card:focus')).toBeInViewport();
  await expect(cardPage.locator('#map-layers input[aria-label$=" layer"]:checked')).toHaveCount(1);
  expect(failures).toEqual([]);
});

test('keeps probe and keyboard controls working without WebGL2', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type === 'webgl2') return null;
      return Reflect.apply(getContext, this, [type, ...args]);
    } as typeof getContext;
  });
  await page.goto('/');
  await expect(map(page)).toHaveAttribute('data-renderer', 'flat');
  await map(page).press('ArrowRight');
  await map(page).press('+');
  await map(page).press('Enter');
  await expect(probe(page)).toContainText('Cells are 0.25°');
  await expect(page).toHaveURL(/lon=116\.7000.*z=1\.400/);
});

test('uses a named single-layer legend for solo, the card action and its shareable link', async ({ page }) => {
  await ready(page);
  const id = await page.locator('#watch-mangrove').count() ? 'mangrove' : 'fixture-tidal';
  const noun = id === 'mangrove' ? 'Mangrove' : 'Tidal';
  const legend = page.locator('.single-legend');
  const initialView = await map(page).screenshot({ scale: 'css' });
  await page.getByRole('button', { name: `Show only ${noun}`, exact: true }).click();
  await expect(legend).toContainText(`Global ${noun} Watch`);
  await expect(legend).toContainText(/% of Earth/);
  await expect(page.locator('#map-layers input[aria-label$=" layer"]:checked')).toHaveCount(1);
  await page.mouse.move(800, 24);
  expect((await map(page).screenshot({ scale: 'css' })).equals(initialView)).toBe(false);

  await page.goto(`/#/watch/${id}`);
  const card = page.locator(`#watch-${id}`);
  await expect(card).toBeFocused();
  await expect(legend).toContainText(`Global ${noun} Watch`);
  await card.getByRole('button', { name: 'Show on globe' }).click();
  await expect(legend).toBeInViewport();
  await expect(page).toHaveURL(/#\/map\?.*s=/);
});

test('shows positive Unwatched land and ocean shares from the grid', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: /^Show only (Atmosphere|Sky)$/ }).click();
  await expect(page.locator('.single-legend')).toContainText('100% of Earth');
  await expect(page.getByRole('checkbox', { name: /^Include blanket Watches/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  const legend = page.locator('.unwatched-legend');
  await expect(legend).toContainText(/Land (?:<0.01|[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)%/);
  await expect(legend).toContainText(/Ocean (?:<0.01|[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)%/);
  if (await page.getByText('Fixture data', { exact: true }).count()) {
    await expect(legend).toContainText('Excluding 1 whole-realm Watch');
  }
});

test('maps an undated Watch only in a current reference view', async ({ page }) => {
  await page.route('**/data/registry.json', async (route) => {
    const response = await route.fetch();
    const registry = await response.json();
    const watch = registry.watches.find(({ id }: { id: string }) => id === 'mangrove' || id === 'fixture-tidal');
    watch.launched = null;
    await route.fulfill({ response, json: registry });
  });
  await ready(page);
  await page.getByRole('slider', { name: 'Observation year' }).press('Home');
  const undated = page.locator('.layer-row').filter({ hasText: 'undated' }).filter({ has: page.getByRole('button', { name: /^Show only/ }) }).first();
  await undated.getByRole('button', { name: /^Show only/ }).click();
  await expect(page.locator('.single-legend')).toContainText('Undated reference');
  await expect(page.getByRole('slider', { name: 'Observation year' })).toHaveValue(String(new Date().getUTCFullYear()));
});

test('the map skip link and headquarters details work with the keyboard', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the map' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(map(page)).toBeFocused();
  await page.getByRole('checkbox', { name: 'Watchers' }).check();
  const headquarters = page.locator('.map-headquarters summary');
  await headquarters.press('Enter');
  await expect(page.locator('.map-headquarters li').first()).toBeVisible();
});

test('double-click zoom leaves an existing probe in place and batches URL writes', async ({ page }) => {
  await ready(page);
  await map(page).press('Enter');
  await expect(page).toHaveURL(/p=106\.7000%2C10\.2000/);
  await map(page).dblclick({ position: { x: 290, y: 290 } });
  await expect(page).toHaveURL(/z=1\.500.*p=106\.7000%2C10\.2000/);
  const writes = await page.evaluate(async () => {
    let count = 0;
    const replace = history.replaceState;
    history.replaceState = (...args) => { count++; replace.apply(history, args); };
    try {
      const target = document.getElementById('map-surface')!;
      for (let i = 0; i < 40; i++) target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      await new Promise((resolve) => setTimeout(resolve, 350));
      return count;
    } finally {
      history.replaceState = replace;
    }
  });
  expect(writes).toBe(1);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('keeps search usable through the wordmark animation at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCount(1);
    const search = page.getByRole('searchbox', { name: 'Search Watches', exact: true });
    const initial = await search.boundingBox();
    await expect(heading.locator('.wordmark > span')).not.toHaveText('*');
    const during = await search.boundingBox();
    expect(during?.width).toBe(initial?.width);
    expect(during!.width).toBeGreaterThanOrEqual(100);
    await search.fill('Watch');
    await expect(search).toHaveValue('Watch');
    const clippedLabels = await page.locator('.chart svg text').evaluateAll((labels) => labels.flatMap((element) => {
      const label = element as SVGTextElement;
      const { x, width } = label.getBBox();
      const chartWidth = label.ownerSVGElement!.width.baseVal.value;
      const fontSize = Number.parseFloat(getComputedStyle(label).fontSize);
      return x < 0 || x + width > chartWidth || fontSize < 12 ? [label.textContent] : [];
    }));
    expect(clippedLabels).toEqual([]);
  });

  test('opens the phone probe tab and exposes the alert links', async ({ page }) => {
    await ready(page);
    await expect(page.getByRole('tab', { name: 'Layers' })).toHaveAttribute('aria-selected', 'true');
    await map(page).tap();
    await expect(page.getByRole('tab', { name: 'Probe' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Collapse map panels' })).toHaveAttribute('aria-expanded', 'true');
    await expect(probe(page).getByRole('heading', { name: 'Vietnam', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(probe(page).locator('.probe-count')).toBeInViewport({ ratio: 1 });
    await expect(probe(page).locator('.probe-list a').first()).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { name: 'Registry', exact: true })).toBeAttached();
    await page.getByText('Get alerts', { exact: true }).first().click();
    await expect(page.getByRole('link', { name: 'Atom feed →' })).toBeVisible();
    await expect(page.locator('.alerts-panel .scan-line')).toContainText('Last successful scan');
    await expect(page.getByRole('link', { name: 'Report a sighting ↗' }).first())
      .toHaveAttribute('href', /\?template=sighting\.yml$/);
  });

  test('vertical swipes scroll the globe and slider while a horizontal drag changes the year', async ({ page, context }) => {
    await ready(page);
    const cdp = await context.newCDPSession(page);
    const scrollY = () => page.evaluate(() => window.scrollY);
    const swipeUp = async (x: number, y: number) => {
      await cdp.send('Input.synthesizeScrollGesture', {
        x, y, yDistance: -290, gestureSourceType: 'touch', speed: 700,
      });
      await expect.poll(scrollY).toBeGreaterThan(0);
    };
    const year = page.getByRole('slider', { name: 'Observation year' });
    const latest = await year.inputValue();
    await swipeUp(195, 370);
    await expect(page).toHaveURL(/\/$/);
    await page.evaluate(() => window.scrollTo(0, 0));
    const slider = (await year.boundingBox())!;
    await swipeUp(slider.x + slider.width * 0.3, slider.y + slider.height / 2);
    await expect(year).toHaveValue(latest);

    await page.evaluate(() => window.scrollTo(0, 0));
    const y = Math.round(slider.y + slider.height / 2);
    const from = Math.round(slider.x + slider.width - 7);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
    for (const offset of [12, 30, 56, 90]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from - offset, y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(year).not.toHaveValue(latest);
    expect(await scrollY()).toBe(0);
  });
});
