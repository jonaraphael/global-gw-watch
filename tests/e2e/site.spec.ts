import { expect, test, type Page } from '@playwright/test';

const map = (page: Page) => page.getByRole('region', { name: 'Coverage map.', exact: false });
const probe = (page: Page) => page.locator('#map-probe');

async function ready(page: Page, path = '/') {
  await page.goto(path);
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
  await expect(probe(page)).toContainText(/census of \d+ Watches.*pressing Enter/);
  await map(page).click();
  await expect(probe(page)).toContainText('Cells are 0.25°');
  await expect(probe(page).getByRole('heading', { name: 'Vietnam', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/p=[^&]+/);
  await expect(probe(page).getByRole('heading', { name: 'Watching here', exact: true })).toBeVisible();
  await expect(probe(page).locator('details[data-group] summary')).toHaveText([/Not watching here/, /Coverage unknown/, /Not active in \d+/]);
  await expect(probe(page).locator('.probe-count')).toBeVisible();
  const hits = probe(page).locator('.probe-group[aria-labelledby="probe-watching"] li');
  const approximate = await hits.getByText(/^approx\./).count();
  await expect(probe(page).locator('.probe-provenance')).toHaveText(`${await hits.count() - approximate} data-derived · ${approximate} approximate`);
  const count = await probe(page).locator('.probe-count').innerText();
  const toggle = page.locator('#map-layers input[aria-label$=" layer"]').first();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  await expect(probe(page).locator('.probe-count')).toHaveText(count, { useInnerText: true });

  const year = page.getByRole('slider', { name: 'Watch operating year' });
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

test('shows positive Unwatched land and ocean shares for both selectable masks', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: /^Show only (Atmosphere|Sky)$/ }).click();
  await expect(page.locator('.single-legend')).toContainText('100% of Earth');
  await expect(page.getByRole('checkbox', { name: /^Include blanket Watches/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  const legend = page.locator('.unwatched-legend');
  for (const name of ['All footprints', 'Data-derived only']) {
    await legend.getByRole('radio', { name }).check();
    await expect(legend.locator('dd')).toHaveCount(1);
    await expect(legend).toContainText(/Land (?:<0.01|[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)%/);
    await expect(legend).toContainText(/Ocean (?:<0.01|[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)%/);
  }
});

test('switches the Unwatched mask and its published share together', async ({ page }) => {
  await page.route('**/data/registry.json', async (route) => {
    const response = await route.fetch();
    const registry = await response.json();
    registry.coverage = { year: 2026, unwatched: {
      all: { earth: 0.21, land: 0.2, ocean: 0.22 }, data_only: { earth: 0.41, land: 0.4, ocean: 0.42 },
    } };
    await route.fulfill({ response, json: registry });
  });
  // This cell is covered by a proxy and lies outside the operating data-derived footprints.
  await ready(page, '/#/map?lon=25.125&lat=48.125&z=8&y=2026&m=unwatched');
  const center = (await map(page).boundingBox())!;
  const clip = { x: Math.floor(center.x + center.width / 2) - 1, y: Math.floor(center.y + center.height / 2) - 1, width: 3, height: 3 };
  const centerCell = () => page.screenshot({ clip, scale: 'css' });
  const shares = page.locator('.unwatched-legend dd');
  await expect(shares).toHaveText('Earth 21% · Land 20% · Ocean 22%');
  const allCell = await centerCell();
  await page.getByRole('radio', { name: 'Data-derived only' }).check();
  await expect(shares).toHaveText('Earth 41% · Land 40% · Ocean 42%');
  await expect.poll(async () => (await centerCell()).equals(allCell)).toBe(false);
  await expect(page).toHaveURL(/m=unwatched-data/);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Data-derived only' })).toBeChecked();
  await expect(shares).toHaveText('Earth 41% · Land 40% · Ocean 42%');
  await page.getByRole('radio', { name: 'All footprints' }).check();
  await expect(shares).toHaveText('Earth 21% · Land 20% · Ocean 22%');
  await expect.poll(async () => (await centerCell()).equals(allCell)).toBe(true);
  await page.getByRole('checkbox', { name: /^Include blanket Watches/ }).check();
  await expect(shares).toHaveText('Earth 0% · Land 0% · Ocean 0%');
});

test('counts only Nature at the 2026 handoff and agrees with the growth table', async ({ page }) => {
  await ready(page, '/#/map?lon=14&lat=50&y=2026&p=14,50');
  const hits = probe(page).locator('.probe-group[aria-labelledby="probe-watching"]');
  await expect(hits.locator('a[href="#/watch/nature"]')).toBeVisible();
  await expect(hits.locator('a[href="#/watch/forest"]')).toHaveCount(0);
  const inactive = probe(page).locator('[data-group="inactive"]');
  await expect(inactive.locator('a[href="#/watch/forest"]')).toBeAttached();
  await expect(inactive.locator('li', { has: page.locator('a[href="#/watch/greenhouse-gas"]') })).toContainText('Planned');
  await expect(page.locator('.watch-count')).toContainText('operating in 2026');
  await expect(page.locator('.watch-count')).toContainText(/\d+ mapped/);
  const count = (await page.locator('.watch-count strong').innerText()).split(' ')[0];
  const growth = page.locator('.growth-chart');
  await growth.getByText('View data table', { exact: true }).click();
  await expect(growth.locator('tr', { has: page.getByRole('rowheader', { name: '2026', exact: true }) }).locator('td').first()).toHaveText(count);
  await expect(page.locator('.tick-track [title^="2025"]').first()).toHaveAttribute('title', /Nature preview/);
});

test('header search preserves applicable filters and clears filters hiding the result', async ({ page }) => {
  await ready(page);
  const search = page.getByRole('searchbox', { name: 'Search Watches', exact: true });
  const realm = page.getByRole('combobox', { name: 'Realm' });
  const results = page.locator('#registry .results');
  const cards = page.locator('#registry .registry-grid:not(.registry-meta) .watch-card');
  await realm.selectOption('land');
  await search.fill('Watch');
  await search.press('Enter');
  await expect(realm).toHaveValue('land');
  await expect(cards.first()).toBeFocused();
  await expect(results).toHaveText(`${await cards.count()} Watches`);

  await realm.selectOption('ice');
  await search.fill('dam');
  await expect(results).toHaveText('0 Watches');
  await search.press('Enter');
  await expect(realm).toHaveValue('');
  await expect(page.locator('#watch-dam')).toBeFocused();
  await expect(cards).toHaveCount(1);
  await expect(results).toHaveText('1 Watch');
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
  await page.getByRole('slider', { name: 'Watch operating year' }).press('Home');
  const undated = page.locator('.layer-row').filter({ hasText: 'undated' }).filter({ has: page.getByRole('button', { name: /^Show only/ }) }).first();
  await undated.getByRole('button', { name: /^Show only/ }).click();
  await expect(page.locator('.single-legend')).toContainText('Undated reference');
  await expect(page.getByRole('slider', { name: 'Watch operating year' })).toHaveValue(String(new Date().getUTCFullYear()));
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
  await expect(page).toHaveURL(/p=106\.7%2C10\.2(?:&|$)/);
  await map(page).dblclick({ position: { x: 290, y: 290 } });
  await expect(page).toHaveURL(/z=1\.500.*p=106\.7%2C10\.2(?:&|$)/);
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
    const wildcard = heading.locator('.wordmark > span');
    await expect(wildcard).toHaveText('*');
    expect((await wildcard.boundingBox())!.width).toBeGreaterThanOrEqual(7);
    await expect(wildcard).not.toHaveText('*');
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

  test('tapping the year track selects the tapped operating year', async ({ page }) => {
    await ready(page);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const year = page.getByRole('slider', { name: 'Watch operating year' });
    const first = Number(await year.getAttribute('min'));
    const last = Number(await year.getAttribute('max'));
    const slider = (await year.boundingBox())!;
    for (const fraction of [0.25, 0.75]) {
      const expectedYear = first + Math.round((last - first) * fraction);
      await page.touchscreen.tap(slider.x + 7 + (slider.width - 14) * fraction, slider.y + slider.height / 2);
      await expect(year).toHaveValue(String(expectedYear));
      await expect(page).toHaveURL(new RegExp(`[?&]y=${expectedYear}(?:&|$)`));
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('opens the phone probe tab and exposes the sighting link', async ({ page }) => {
    await ready(page);
    const hint = page.getByText('Tap the globe to probe a location', { exact: true });
    await expect(hint).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('tab', { name: 'Layers' })).toHaveAttribute('aria-selected', 'true');
    await map(page).tap();
    await expect(hint).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Probe' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Collapse map panels' })).toHaveAttribute('aria-expanded', 'true');
    await expect(probe(page).getByRole('heading', { name: 'Vietnam', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(probe(page).locator('.probe-count')).toBeInViewport({ ratio: 1 });
    await expect(probe(page).locator('.probe-list a').first()).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { name: 'Registry', exact: true })).toBeAttached();
    await expect(page.getByText('Get alerts', { exact: true })).toHaveCount(0);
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
    const year = page.getByRole('slider', { name: 'Watch operating year' });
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

test('reads Watches over time by hover and keyboard, then extrapolates to one Watch per human', async ({ page }) => {
  await page.goto('/#registry');
  const chart = page.locator('#registry .growth-chart');
  await expect(chart.getByRole('heading', { name: 'Watches over time' })).toBeVisible();
  const plot = chart.locator('.growth-plot');
  const svg = plot.locator('svg');
  await svg.scrollIntoViewIfNeeded();
  const box = (await svg.boundingBox())!;
  await svg.hover({ position: { x: box.width * 0.75, y: box.height / 2 } });
  await expect(chart.locator('.growth-tooltip strong')).toHaveText(/^\d{4}: \d+ Watch(es)? operating$/);
  await page.mouse.move(0, 0);
  await plot.focus();
  await page.keyboard.press('End');
  await expect(chart.locator('.growth-tooltip strong')).toHaveText(new RegExp(`^${new Date().getUTCFullYear()}: \\d+ Watches operating$`));
  await page.keyboard.press('Home');
  await expect(chart.locator('.growth-tooltip strong')).toHaveText(/^\d{4}: 1 Watch operating$/);

  await chart.getByRole('button', { name: 'Extrapolate' }).click();
  await expect(chart.getByRole('button', { name: 'Reset' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chart.locator('.growth-annotation')).toContainText('Global Watcher Watch');
  await expect(chart.locator('.growth-result')).toContainText(/doubles every \d+\.\d years and reaches 8\.3 billion Watches in \d{4}/);
  await expect(chart.locator('.fit-line')).toHaveCount(1);
  await chart.getByRole('button', { name: 'Reset' }).click();
  await expect(chart.locator('.growth-annotation')).toHaveCount(0);
  await expect(chart.locator('.fit-line')).toHaveCount(0);
});
