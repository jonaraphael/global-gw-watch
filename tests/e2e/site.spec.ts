import { expect, test, type Page } from '@playwright/test';
import { gunzipSync } from 'node:zlib';
import { watchLabels, type RegistryData } from '../../src/data/types';
import { isAlive, watchBit } from '../../src/globe/grid';

const map = (page: Page) => page.getByRole('region', { name: 'Coverage map.', exact: false });
const probe = (page: Page) => page.locator('#map-probe');
const registryRequest = /\/data\/registry\.json\?v=[a-f0-9]{16}$/;

async function ready(page: Page, path = './') {
  await page.goto(path);
  await expect(map(page)).toHaveAttribute('data-renderer', 'webgl2');
  await page.waitForLoadState('networkidle');
}

for (const clock of ['2027-01-02', '2028-01-01']) {
  test(`holds the census at the published year with browser clock ${clock}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${clock}T12:00:00Z`));
    const response = page.waitForResponse(registryRequest);
    await ready(page);
    const registry: RegistryData = await (await response).json();
    const operating = registry.watches.filter((watch) => isAlive(watch, 2026));
    const mapped = operating.filter((watch) => watchBit(watch));
    const timeline = page.getByRole('region', { name: 'Watch operating timeline' });
    await expect(timeline).not.toContainText(/census year|checked|fixed snapshots/i);
    const method = page.locator('#method').getByText(/^The timeline counts a Watch/);
    await expect(method).toContainText(`The ${registry.census_year} census was checked on ${registry.census_checked}.`);
    await expect(method.locator('time')).toHaveAttribute('datetime', registry.census_checked);
    await expect(method).toContainText('Footprints use fixed snapshots.');
    const slider = page.getByRole('slider', { name: 'Watch operating year' });
    await expect(slider).not.toHaveAttribute('aria-describedby', 'time-footprints');
    await expect(slider).toHaveAttribute('max', '2026');
    await expect(slider).toHaveValue('2026');
    await expect(page.locator('.watch-count strong')).toHaveText(`${operating.length} Watches`);
    await expect(page.locator('.watch-count span')).toHaveText(['operating in 2026', `${mapped.length} mapped`]);
    const chart = page.locator('.growth-chart');
    await chart.getByText('View data table', { exact: true }).click();
    await expect(chart.getByRole('row').last().getByRole('rowheader')).toHaveText('2026');
    await expect(chart.getByRole('row').last().getByRole('cell').first()).toHaveText(String(operating.length));
    await expect(chart.getByRole('rowheader', { name: /2027|2028/ })).toHaveCount(0);
    await page.goto('./#/map?y=2028');
    await expect(slider).toHaveValue('2026');
    await expect(page.getByText(/operating in 202[78]/)).toHaveCount(0);
  });
}

test('loads fixed app filenames and stages requests on a versioned data URL', async ({ page, baseURL }) => {
  const local = new Map<string, string>();
  const base = new URL(baseURL!).pathname;
  page.on('request', (request) => {
    const url = new URL(request.url());
    local.set(url.pathname.slice(base.length), url.searchParams.get('v') ?? '');
  });
  await ready(page);
  for (const path of ['assets/app.js', 'assets/app.css']) expect(local.get(path)).toMatch(/^[a-f0-9]{16}$/);
  const data = [...local].filter(([path]) => path.startsWith('data/'));
  expect(data.length).toBeGreaterThanOrEqual(4);
  const versions = [...new Set(data.map(([, version]) => version))];
  expect(versions).toHaveLength(1);
  expect(versions[0]).toMatch(/^[a-f0-9]{16}$/);
});

for (const recover of [true, false]) {
  test(`reloads registry and grids once when deployed ${recover ? 'coverage' : 'land'} bytes disagree`, async ({ page }) => {
    const paths = [/\/data\/registry\.json\?/, /\/data\/coverage\.u32\.gz\?/, /\/data\/land\.u8\.gz\?/];
    const corrupt = paths[recover ? 1 : 2];
    const requests: string[][] = [];
    await page.exposeFunction('recordDataFetch', (url: string, cache: string) => {
      if (paths.some((pattern) => pattern.test(url))) requests.push([url, cache]);
    });
    await page.addInitScript(() => {
      const original = window.fetch;
      const { recordDataFetch } = window as typeof window & { recordDataFetch(url: string, cache: string): void };
      window.fetch = (input, options) => {
        recordDataFetch(String(input), options?.cache ?? 'default');
        return original(input, options);
      };
    });
    let registryFetches = 0;
    await page.route(registryRequest, async (route) => {
      const response = await route.fetch();
      const registry: RegistryData = await response.json();
      if (++registryFetches === 2) registry.census_checked = '2026-12-01';
      await route.fulfill({ response, json: registry });
    });
    let gridFetches = 0;
    await page.route(corrupt, async (route) => {
      const response = await route.fetch();
      let bytes = await response.body();
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
      // Serve pre-decoded bytes, as a static server can when it sends HTTP gzip encoding.
      if (++gridFetches === 1 || !recover) bytes[0] ^= 1;
      await route.fulfill({ body: bytes, contentType: 'application/octet-stream' });
    });

    await ready(page, './#/map?m=unwatched');
    if (recover) {
      await expect(page.locator('.unwatched-shares dd')).toHaveText(/^Earth .* · Land .* · Ocean .*%$/);
      await expect(page.locator('#method').getByText(/^The timeline counts a Watch/).locator('time')).toHaveText('2026-12-01');
    } else {
      await expect(page.getByRole('status').filter({ hasText: 'Coverage data could not be loaded.' })).toBeVisible();
      await expect(page.locator('.unwatched-legend')).toHaveCount(0);
    }
    for (const pattern of paths) {
      expect(requests.filter(([url]) => pattern.test(url)).map(([, cache]) => cache)).toEqual(['default', 'reload']);
    }
  });
}

test('recovers from an empty search and an unknown Watch link', async ({ page }) => {
  await ready(page, './#/watch/nope');
  const notice = page.locator('.watch-notice');
  await expect(notice).toContainText('This Watch is absent from the registry.');
  await notice.getByRole('link', { name: 'Browse the registry' }).click();
  await expect(notice).toHaveCount(0);
  const registry = page.locator('#registry');
  const search = registry.getByRole('searchbox');
  await search.fill('zqxwvvxx');
  await expect(registry.locator('.results')).toHaveText('No Watches match this search or these filters.');
  await expect(registry.locator('.watch-card')).toHaveCount(0);
  await registry.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toHaveValue('');
  await expect(registry.locator('.results')).toHaveText(/^\d+ Watches$/);
});

test('names the nearest country at the Sundarbans probe', async ({ page }) => {
  await ready(page, './#/map?lon=89.2&lat=21.9&z=3&p=89.2,21.9');
  await expect(probe(page).getByRole('heading', { name: 'Near Bangladesh', exact: true })).toBeVisible();
  await expect(probe(page).locator('.probe-place p')).toHaveText(/21.9°N\s+89.2°E/);
});

test('shows name and operating evidence beside the Dam status and release', async ({ page }) => {
  const response = page.waitForResponse(registryRequest);
  await ready(page, './#/watch/dam');
  const registry: RegistryData = await (await response).json();
  const watch = registry.watches.find(({ id }) => id === 'dam')!;
  const card = page.locator('#watch-dam');
  await expect(card.locator('.watch-name-evidence a')).toHaveText(`“${watch.name_evidence!.quote}” ↗`);
  await expect(card.locator('.watch-name-evidence a')).toHaveAttribute('href', watch.name_evidence!.url);
  await expect(card.getByRole('link', { name: `Operation documented ${watch.evidence!.date.slice(0, 7)} ↗` }))
    .toHaveAttribute('href', watch.evidence!.source);
  await expect(card.locator('.watch-heading')).toContainText('Dormant');
  await expect(card.locator('.watch-heading')).toContainText('Last data release 2024-07');
  await expect(card.locator('.name-audit').getByText(/91\.5% of estimated .*storage/)).toHaveCount(1);
  await expect(card.locator('.range-link:has(> img.range-image) + .card-actions')).toContainText('Show on globe');
});

test('dates each Mangrove series in the card header', async ({ page }) => {
  await ready(page, './#/watch/mangrove');
  const card = page.locator('#watch-mangrove');
  await expect(card.locator('.watch-series-dates')).toHaveText('Extent through 2025 · Loss alerts through Jun 2026');
  await expect(card.getByText('Extent · Annual', { exact: true })).toBeVisible();
  await expect(card.getByText('Loss alerts · 2026-06', { exact: true })).toBeVisible();
});

test('probes the WebGL globe, changes layers and year, and opens a registry card', async ({ page, context }) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()); });
  page.on('request', (request) => {
    if (new URL(request.url()).hostname !== '127.0.0.1') failures.push(request.url());
  });
  page.on('requestfailed', (request) => { failures.push(request.url()); });
  page.on('response', (response) => { if (response.status() >= 400) failures.push(response.url()); });
  await ready(page);
  await expect(page).toHaveTitle('Global * Watch');
  await expect(probe(page)).toContainText('Pick a point on the globe to see which ones cover it.');
  await expect(page.locator('.map-stage')).not.toContainText(/orthographic|equirectangular|0\.25°/i);
  await map(page).click();
  await expect(probe(page)).not.toContainText('Cells are 0.25°');
  await expect(page.locator('#method')).toContainText('Cells are 0.25°, about 28 km at the equator.');
  await expect(probe(page).getByRole('heading', { name: 'Vietnam', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/p=[^&]+/);
  await expect(probe(page).getByRole('heading', { name: 'Watching here', exact: true })).toBeVisible();
  await expect(probe(page).locator('details[data-group] > summary')).toHaveText([/Outside mapped footprint/, /Coverage unknown/, /Not active in \d+/]);
  await expect(probe(page).locator('.probe-count')).toBeVisible();
  const hits = probe(page).locator('.probe-group[aria-labelledby="probe-watching"] li');
  const approximate = await hits.getByText(/^approx\./).count();
  const watching = await hits.count();
  await expect(probe(page).locator('.probe-provenance')).toHaveText(watching
    ? `${watching - approximate} data-derived · ${approximate} approximate` : /^None in \d{4}\.$/);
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
  await page.goto('./');
  await expect(map(page)).toHaveAttribute('data-renderer', 'flat');
  await map(page).press('ArrowRight');
  await map(page).press('+');
  await map(page).press('Enter');
  await expect(probe(page).getByRole('heading', { name: 'Watching here', exact: true })).toBeVisible();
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

  await page.goto(`./#/watch/${id}`);
  const card = page.locator(`#watch-${id}`);
  await expect(card).toBeFocused();
  await expect(legend).toContainText(`Global ${noun} Watch`);
  await card.getByRole('button', { name: 'Show on globe' }).click();
  await expect(legend).toBeInViewport();
  await expect(page).toHaveURL(/#\/map\?.*s=/);
});

test('shows the Unwatched shares and mask membership for both selectable masks', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: /^Show only (Atmosphere|Sky)$/ }).click();
  await expect(page.locator('.single-legend')).toContainText('100% of Earth');
  await expect(page.getByRole('checkbox', { name: /^Include blanket Watches/ })).not.toBeChecked();
  const blanketLayer = page.getByRole('checkbox', { name: /^(Atmosphere|Sky) layer$/ });
  const fishingLayer = page.getByRole('checkbox', { name: /^(Fishing|Current) layer$/ });
  await expect(blanketLayer).toBeChecked();
  await expect(fishingLayer).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await expect(blanketLayer).not.toBeChecked();
  await expect(blanketLayer).toBeDisabled();
  await expect(fishingLayer).toBeChecked();
  await expect(fishingLayer).toBeDisabled();
  const legend = page.locator('.unwatched-legend');
  const heading = page.locator('.layer-heading > span');
  const mapped = await page.locator('#map-layers input[aria-label$=" layer"]').count();
  for (const name of ['All footprints', 'Data-derived only']) {
    await legend.getByRole('radio', { name }).check();
    const dataOnly = name === 'Data-derived only';
    const { footprintCount, text } = await recomputeUnwatched(page, dataOnly ? 'data' : 'all');
    await expect(heading).toHaveText(`${footprintCount} of ${mapped} counted`);
    await expect(legend.locator('dd')).toHaveText(text);
    await expect(legend).not.toContainText(/footprints? used|A cell counts for a Watch|Footprint vintages|(?:Includes|Excludes) .*footprints/i);
    await expect(legend).toContainText(/\d+ operating Watch(?: has|es have) no map/);
    await expect(legend).toContainText('No Watch mapped');
    await expect(legend).not.toContainText(/grid.cell/i);
    await expect(legend).toContainText(/is the only Watch mapped over .*% of Earth/);
    await expect(legend.getByRole('link', { name: 'How this is measured' })).toHaveAttribute('href', '#method-unwatched');
  }
  await page.getByRole('button', { name: 'Watch density Return' }).click();
  await expect(heading).toHaveText(`1 of ${mapped} shown`);
  await expect(blanketLayer).toBeChecked();
  await expect(fishingLayer).not.toBeChecked();
  await expect(fishingLayer).toBeEnabled();
});

test('opens the Unwatched method from the desktop legend and lists footprint vintages by Watch', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 600 });
  const response = page.waitForResponse(registryRequest);
  await ready(page, './#/map?m=unwatched');
  const registry: RegistryData = await (await response).json();
  const legend = page.locator('.unwatched-legend');
  const link = legend.getByRole('link', { name: 'How this is measured' });
  await expect(link).toBeInViewport({ ratio: 1 });
  await link.click();
  await expect(page).toHaveURL(/#method-unwatched$/);
  const method = page.locator('#method-unwatched');
  await expect(method.getByRole('heading')).toBeInViewport({ ratio: 1 });
  await expect(method).toContainText('Grid-cell area with no mapped footprint');
  await expect(method).toContainText(/Fishing alone in grid cells spanning .*% of Earth/);
  await expect(method).toContainText('A cell counts for a Watch when it contains a source point or overlaps a source polygon or a qualifying native pixel.');
  await expect(method).toContainText('Data-derived only excludes them.');
  await expect(method).toContainText('blanket Watches');
  const watches = registry.watches.filter((watch) => !watch.meta);
  const labelFor = watchLabels(watches);
  const expected = watches.filter((watch) => watchBit(watch) && watch.footprint.vintage)
    .sort((a, b) => labelFor(a).localeCompare(labelFor(b), 'en'))
    .map((watch) => `${labelFor(watch)}: ${watch.footprint.vintage}`);
  const vintages = page.locator('#method .method-vintages');
  const summary = vintages.locator('summary');
  await expect(summary).toHaveText(`Footprint vintages (${expected.length})`);
  await summary.click();
  await expect(vintages.locator('li')).toHaveText(expected);
  await expect(vintages.locator('li').first()).toBeVisible();
});

async function recomputeUnwatched(page: Page, mode: 'all' | 'data', blankets = false) {
  const download = page.locator('a[download][href*="registry.json"]');
  await expect(download).toBeAttached();
  const url = await download.getAttribute('href');
  return page.evaluate(async ({ mode, blankets, url }) => {
    const registryURL = new URL(url!, location.href);
    const download = async (asset: string) => {
      const url = new URL(asset, registryURL);
      url.search = registryURL.search;
      const bytes = await (await fetch(url)).arrayBuffer();
      if (new Uint8Array(bytes)[0] !== 0x1f) return bytes;
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    };
    const [registry, bytes, landBytes] = await Promise.all([
      fetch(registryURL).then((response) => response.json() as Promise<RegistryData>),
      download('coverage.u32.gz'), download('land.u8.gz'),
    ]);
    const year = Number((document.getElementById('watch-year') as HTMLInputElement).value);
    let allMask = 0, dataMask = 0;
    for (const watch of registry.watches) {
      if (watch.meta || watch.launched == null || watch.launched > year || watch.footprint.bit == null) continue;
      const service = watch.service;
      if (service?.state === 'planned' || service?.state === 'paused' && Number(service.since?.slice(0, 4)) <= year) continue;
      const last = watch.ended == null ? watch.last_verified?.year ?? Infinity : watch.ended - Number(Boolean(watch.successor));
      if (year > last || watch.footprint.fidelity === 'planned') continue;
      if (!blankets && (watch.audit.planet_share?.value ?? 0) >= 0.99) continue;
      allMask |= 1 << watch.footprint.bit;
      if (watch.footprint.fidelity !== 'proxy') dataMask |= 1 << watch.footprint.bit;
    }
    const mask = mode === 'all' ? allMask : dataMask;
    const grid = new DataView(bytes);
    const land = new Uint8Array(landBytes);
    const total = [0, 0, 0], open = [0, 0, 0];
    let proxy: [number, number] | null = null;
    for (let row = 0; row < 720; row++) {
      const lat = 90 - (row + 0.5) / 4;
      const weight = Math.cos(lat * Math.PI / 180);
      for (let col = 0; col < 1440; col++) {
        const cell = row * 1440 + col;
        const bits = grid.getUint32(cell * 4, true);
        const landWeight = weight * land[cell] / 255;
        total[0] += weight;
        total[1] += landWeight;
        total[2] += weight - landWeight;
        if (!(bits & mask)) {
          open[0] += weight;
          open[1] += landWeight;
          open[2] += weight - landWeight;
        }
        const lon = (col + 0.5) / 4 - 180;
        if (!proxy && lat > 35 && lat < 60 && lon > -15 && lon < 45 && (bits & allMask) && !(bits & dataMask)) proxy = [lon, lat];
      }
    }
    const labels = ['Earth', 'Land', 'Ocean'];
    const text = open.map((value, index) => {
      const share = value / total[index];
      const formatted = share > 0 && share < 0.0001 ? '<0.01%' : new Intl.NumberFormat('en', {
        style: 'percent', maximumFractionDigits: share < 0.1 ? 2 : 1,
      }).format(share);
      return `${labels[index]} ${formatted}`;
    }).join(' · ');
    const footprintCount = (mask >>> 0).toString(2).replaceAll('0', '').length;
    return { text, proxy, footprintCount };
  }, { mode, blankets, url });
}

test('includes a whole-realm proxy and recomputes both masks after a Fishing pause', async ({ page }) => {
  let paused = false;
  await page.route(registryRequest, async (route) => {
    const response = await route.fetch();
    const registry: RegistryData = await response.json();
    registry.watches.find(({ id }) => id === 'nature')!.footprint.kind = 'realm';
    if (paused) {
      registry.watches.find(({ id }) => id === 'fishing')!.service = { state: 'paused', since: '2026-01', source: null, note: null };
    }
    // Simulate a registry edit without rebuilding the census figures.
    await route.fulfill({ response, json: registry });
  });
  await ready(page, './#/map?y=2026&m=unwatched');
  const all = await recomputeUnwatched(page, 'all');
  expect(all.proxy).not.toBeNull();
  const [lon, lat] = all.proxy!;
  await page.goto(`./#/map?lon=${lon}&lat=${lat}&z=8&y=2026&m=unwatched`);
  const center = (await map(page).boundingBox())!;
  const clip = { x: Math.floor(center.x + center.width / 2) - 1, y: Math.floor(center.y + center.height / 2) - 1, width: 3, height: 3 };
  const centerCell = () => page.screenshot({ clip, scale: 'css' });
  const shares = page.locator('.unwatched-legend dd');
  await expect(shares).toHaveText(all.text);
  const allCell = await centerCell();
  const dataRadio = page.getByRole('radio', { name: 'Data-derived only' });
  const allRadio = page.getByRole('radio', { name: 'All footprints' });
  const blanketToggle = page.getByRole('checkbox', { name: /^Include blanket Watches/ });
  await dataRadio.check();
  const before = (await recomputeUnwatched(page, 'data')).text;
  await expect(shares).toHaveText(before);
  await expect.poll(async () => (await centerCell()).equals(allCell)).toBe(false);
  await expect(blanketToggle).toBeDisabled();
  await expect(blanketToggle).toHaveAccessibleDescription('Unavailable with Data-derived only.');
  await expect(page).toHaveURL(/m=unwatched-data/);
  await page.reload();
  await expect(dataRadio).toBeChecked();
  await expect(shares).toHaveText(before);
  await allRadio.check();
  await expect(shares).toHaveText(all.text);
  await expect.poll(async () => (await centerCell()).equals(allCell)).toBe(true);
  await blanketToggle.check();
  await expect(shares).toHaveText((await recomputeUnwatched(page, 'all', true)).text);
  await expect(shares).toHaveText('Earth 0% · Land 0% · Ocean 0%');
  await dataRadio.check();
  await expect(blanketToggle).toBeDisabled();
  await expect(shares).toHaveText(before);
  await expect(page).toHaveURL(/m=unwatched-data/);

  paused = true;
  await page.reload();
  const after = (await recomputeUnwatched(page, 'data')).text;
  expect(after).not.toBe(before);
  await expect(shares).toHaveText(after);
  await expect(page.getByRole('checkbox', { name: 'Fishing layer' })).toHaveAccessibleDescription('paused 2026');
});

test('Map and wordmark links carry the 3× Czechia probe through Registry and into a fresh page', async ({ page, context }) => {
  await ready(page, './#/map?lon=14&lat=50&z=3&y=2026');
  const year = page.getByRole('slider', { name: 'Watch operating year' });
  await year.press('ArrowLeft');
  const layer = page.getByRole('checkbox', { name: 'Fishing layer' });
  await layer.uncheck();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await page.getByRole('radio', { name: 'Data-derived only' }).check();
  await map(page).press('Enter');
  await expect(probe(page).getByRole('heading', { name: 'Czechia' })).toBeVisible();
  await expect(page).toHaveURL(/p=14%2C50/);
  const sharedHash = new URL(page.url()).hash;
  const query = new URLSearchParams(sharedHash.slice('#/map?'.length));
  expect(Object.fromEntries(query)).toMatchObject({ lon: '14.0000', lat: '50.0000', z: '3.000', y: '2025', m: 'unwatched-data', p: '14,50' });
  expect(parseInt(query.get('l')!, 16) & 1).toBe(0);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const mapLink = nav.getByRole('link', { name: 'Map', exact: true });
  await nav.getByRole('link', { name: 'Registry', exact: true }).click();
  await expect(page).toHaveURL(/#registry$/);
  await expect(mapLink).toHaveAttribute('href', sharedHash);
  await expect(page.locator('.brand a')).toHaveAttribute('href', sharedHash);
  await mapLink.click();
  expect(new URL(page.url()).hash).toBe(sharedHash);
  await expect(map(page)).toBeInViewport();
  await expect(probe(page).getByRole('heading', { name: 'Czechia' })).toBeVisible();

  const fresh = await context.newPage();
  await ready(fresh, page.url());
  await expect(fresh.getByRole('slider', { name: 'Watch operating year' })).toHaveValue('2025');
  await expect(fresh.locator('.map-coordinate')).toHaveText('3×');
  const freshFishing = fresh.getByRole('checkbox', { name: 'Fishing layer' });
  await expect(freshFishing).toBeDisabled();
  await expect(freshFishing).toBeChecked();
  await expect(fresh.getByRole('radio', { name: 'Data-derived only' })).toBeChecked();
  await expect(probe(fresh).getByRole('heading', { name: 'Czechia' })).toBeVisible();
  await expect(probe(fresh).locator('.probe-place p')).toHaveText(/50.0°N\s+14.0°E/);
});

test('counts only Nature at the 2026 handoff and agrees with the growth table', async ({ page }) => {
  await ready(page, './#/map?lon=14&lat=50&y=2026&p=14,50');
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
  await expect(page.locator('.layer-heading > span')).toHaveText(/^\d+ of \d+ shown$/);
  await expect(page.getByRole('checkbox', { name: 'Forest layer' })).toHaveAccessibleDescription('renamed 2026');
  await expect(page.getByRole('checkbox', { name: /^Water \(Deltares\) layer$/ })).toHaveAccessibleDescription('paused 2026');
  await expect(page.getByRole('checkbox', { name: 'Atmosphere layer' })).toHaveAccessibleDescription('blanket');
  await expect(page.locator('#map-layers a[href="#/watch/greenhouse-gas"]')).toHaveAccessibleDescription('planned');
  await expect(probe(page).locator('.probe-blankets > summary')).toContainText('Global scope (approximate)');
});

test('keeps the Czechia map through layer info, a probe card and header search', async ({ page, context }) => {
  await ready(page, './#/map?lon=14&lat=50&z=3&y=2025&p=14,50');
  const mapLink = page.getByRole('link', { name: 'Map', exact: true });
  const fishing = page.getByRole('checkbox', { name: 'Fishing layer' });
  const legend = page.locator('.unwatched-legend dd');
  await fishing.uncheck();
  await page.getByRole('checkbox', { name: 'The Unwatched' }).check();
  await page.getByRole('radio', { name: 'Data-derived only' }).check();
  await expect(page.getByRole('radio', { name: 'Data-derived only' })).toBeChecked();
  await expect(legend).toHaveText(/^Earth /);
  const mapHash = (await mapLink.getAttribute('href'))!;
  const query = new URLSearchParams(mapHash.split('?')[1]);
  expect(Object.fromEntries(query)).toMatchObject({ lon: '14.0000', lat: '50.0000', z: '3.000', y: '2025', m: 'unwatched-data', p: '14,50' });
  expect(Number.parseInt(query.get('l')!, 16) & 1).toBe(0);
  const shares = await legend.innerText();
  const expectMap = async () => {
    await expect(mapLink).toHaveAttribute('href', mapHash);
    await mapLink.click();
    await expect(page).toHaveURL(/#\/map\?/);
    expect(new URL(page.url()).hash).toBe(mapHash);
    await expect(probe(page).getByRole('heading', { name: 'Czechia' })).toBeVisible();
    await expect(probe(page).locator('.probe-place p')).toHaveText(/50.0°N\s+14.0°E/);
    await expect(page.getByRole('slider', { name: 'Watch operating year' })).toHaveValue('2025');
    await expect(page.locator('.map-coordinate')).toHaveText('3×');
    await expect(fishing).toBeDisabled();
    await expect(fishing).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Data-derived only' })).toBeChecked();
    await expect(legend).toHaveText(shares);
  };
  await page.getByRole('button', { name: 'Registry card for Fishing' }).click();
  await expect(page.locator('#watch-fishing')).toBeFocused();
  await expectMap();

  const inactive = probe(page).locator('[data-group="inactive"]');
  await inactive.locator(':scope > summary').click();
  await inactive.getByRole('link', { name: 'Nature', exact: true }).click();
  await expect(page.locator('#watch-nature')).toBeFocused();
  await expectMap();

  const search = page.getByRole('searchbox', { name: 'Search Watches', exact: true });
  await search.fill('McGill');
  await search.press('Enter');
  await expect(page.locator('#watch-dam')).toBeFocused();
  await expectMap();

  const direct = await context.newPage();
  await ready(direct, './#/watch/fishing');
  await expect(direct.locator('#watch-fishing')).toBeFocused();
  await expect(direct.getByRole('checkbox', { name: 'Fishing layer' })).toBeChecked();
  await expect(direct.locator('#map-layers input[aria-label$=" layer"]:checked')).toHaveCount(1);
  await expect(direct.getByRole('checkbox', { name: 'The Unwatched' })).not.toBeChecked();
  await expect(direct.locator('.single-legend')).toContainText('Global Fishing Watch');
});

test('opens the Nature footprint documentation in Method by keyboard and by touch', async ({ page, browser, baseURL }) => {
  await ready(page, './#/map?lon=14&lat=50&y=2026&p=14,50');
  const nature = probe(page).locator('[aria-labelledby="probe-watching"] li', { has: page.locator('a[href="#/watch/nature"]') });
  await expect(nature).toContainText('approx.');
  await expect(nature).not.toContainText(/2020|Copernicus/);
  await expect(page.locator('.layer-row').filter({ has: page.getByRole('checkbox', { name: 'Nature layer' }) })
    .locator('.approx')).toHaveAttribute('title', 'Approximate footprint');
  const proxyNotes = (target: Page) => target.locator('#method details').filter({ hasText: /^Proxy footprints \(/ });
  const summary = proxyNotes(page).locator('summary');
  const recipe = proxyNotes(page).locator('li').filter({ hasText: /^Nature ·/ });
  await expect(recipe).toBeHidden();
  await summary.press('Enter');
  await expect(recipe).toBeVisible();
  await expect(recipe).toContainText('Copernicus');
  await expect(recipe.getByRole('link')).toHaveAttribute('href', 'https://cds.climate.copernicus.eu/datasets/satellite-land-cover?tab=overview');
  await summary.press('Space');
  await expect(recipe).toBeHidden();

  const touch = await browser.newContext({ baseURL, viewport: { width: 320, height: 720 }, hasTouch: true, isMobile: true });
  try {
    const mobile = await touch.newPage();
    await ready(mobile, './#method');
    await proxyNotes(mobile).locator('summary').tap();
    await expect(proxyNotes(mobile).locator('li').filter({ hasText: /^Nature ·/ }).getByRole('link')).toBeVisible();
  } finally {
    await touch.close();
  }
});

test('shows last-verified years and announced cadence in the map and registry', async ({ page }) => {
  await ready(page, './#/map?lon=14&lat=50&y=2026&p=14,50');
  await expect(page.locator('.tick-track [title^="2020"]')).toHaveAttribute('title', /Lake.*last verified/);
  await expect(page.locator('.tick-track [title^="2022"]')).toHaveAttribute('title', /Reef last verified/);
  const inactive = probe(page).locator('[data-group="inactive"]');
  await inactive.locator(':scope > summary').click();
  for (const [id, launched, verified] of [
    ['lake-2017', '2017', '2020'], ['reef', '2021', '2022'], ['flood', '2010', '2010'], ['mining-monash', '2022', '2024'],
  ]) {
    const card = page.locator(`#watch-${id}`);
    const since = card.locator('.watch-fields div').filter({ has: page.getByText('Since', { exact: true }) });
    await expect(since).toContainText(`${launched} · last verified ${verified}`);
    const inactiveRow = inactive.locator('li', { has: page.locator(`a[href="#/watch/${id}"]`) });
    await expect(inactiveRow).toContainText(`last verified ${verified}`);
    await expect(since.getByRole('link', { name: `last verified ${verified}` })).toHaveAttribute('href', /^https:\/\//);
    await expect(page.locator(`#map-layers a[href="#/watch/${id}"]`)).toHaveAccessibleDescription(`last verified ${verified}`);
  }
  const cadence = 'Twice yearly (announced)';
  const renewables = probe(page).locator('li', { has: page.locator('a[href="#/watch/renewables"]') });
  await expect(renewables.getByText(cadence, { exact: true })).toBeVisible();
  const renewablesCard = page.locator('#watch-renewables');
  await expect(renewablesCard.locator('.watch-status')).toHaveText(/ExtantChecked \d{4}-\d{2}-\d{2}/);
  const audit = renewablesCard.locator('.audit-gauges');
  await expect(audit).toContainText(cadence);
  await expect(renewablesCard.locator('.watch-dates')).toContainText('Data through 2024-06');
  await expect(renewablesCard.getByRole('link', { name: 'Last data release 2025-03 ↗' }))
    .toHaveAttribute('href', 'https://www.planet.com/pulse/global-renewables-watch/');
  const chart = page.locator('.chart', { has: page.getByRole('heading', { name: 'How watchful' }) });
  await expect(chart.locator('svg title').filter({ hasText: 'Renewables' })).toHaveText(`Renewables · ${cadence}`);
  await chart.getByText('View data table', { exact: true }).click();
  await expect(chart.getByRole('row', { name: /Renewables Twice yearly \(announced\)/ })).toBeVisible();
});

test('keeps footprint reasons in Method and distinguishes a map viewer from a coordinate link', async ({ page }) => {
  await ready(page, './#/map?lon=14&lat=50&y=2026&p=14,50');
  const misses = probe(page).locator('[data-group="absent"]');
  await misses.locator(':scope > summary').click();
  const miss = misses.locator('li', { has: page.locator('a[href="#/watch/dam"]') });
  await expect(miss).toContainText('Data-derived');
  await expect(miss).not.toContainText(/reservoir polygon|Version 1 inventory/);
  const method = page.locator('#method');
  const notes = method.locator('details').filter({ hasText: /^Other footprint notes \(/ });
  await expect(notes.locator('li').filter({ hasText: /^Dam ·/ })).toContainText('No reservoir polygon or river barrier point in this cell.');
  await expect(method.locator('.method-vintages li').filter({ hasText: /^Dam:/ })).toHaveText('Dam: Version 1 inventory (2024 release)');
  const nature = probe(page).locator('li', { has: page.locator('a[href="#/watch/nature"]') });
  await expect(nature.getByRole('link', { name: 'Open here →' })).toHaveAttribute('href', /[?&]map=/);

  await ready(page, './#/map?lon=-114.74&lat=36.02&y=2026&p=-114.74,36.02');
  const dam = probe(page).locator('li', { has: page.locator('a[href="#/watch/dam"]') });
  await expect(dam.getByRole('link', { name: 'Open map →' })).toHaveAttribute('href', 'https://gdw-viewer.web.app/');
  await expect(page.locator('#watch-dam .audit-basis').filter({ hasText: /91\.5% of estimated .*storage/ })).toHaveCount(1);
  await expect(page.locator('#watch-dam .audit-basis').last()).toContainText('8,110 km³');
  await expect(page.locator('#method')).toContainText('in the unit its source reports, such as area, volume or count');
  const cryosphere = page.locator('#method .attribution li').filter({ hasText: 'Global Cryosphere Watch' });
  await expect(cryosphere.getByRole('link', { name: /Natural Earth/ })).toHaveAttribute('href', /naturalearthdata\.com/);
  await expect(cryosphere.getByRole('link', { name: /OSCAR\/Surface/ })).toHaveAttribute('href', 'https://oscar.wmo.int/surface/');
});

test('fits the wordmark, navigation and search with no scan status at 320 and 1440 px', async ({ page }) => {
  for (const [width, height] of [[320, 568], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await ready(page);
    const header = page.locator('.site-header');
    const nav = header.getByRole('navigation', { name: 'Main navigation' });
    const links = nav.getByRole('link');
    await expect(links).toHaveText(['Map', 'Registry', 'To watch for', 'State', 'Method']);
    await expect(header).not.toContainText(/\bscan\b|certificate logs|fixture data/i);
    await expect(header.getByRole('link', { name: /^Scan(?: status)?$/i, includeHidden: true })).toHaveCount(0);
    await expect(header.locator('a[href="#scan-status"]')).toHaveCount(0);
    const brand = header.getByRole('link', { name: 'Global * Watch', exact: true });
    const search = header.getByRole('searchbox', { name: 'Search Watches' });
    for (const element of [brand, search, ...await links.all()]) {
      await expect(element).toBeInViewport({ ratio: 1 });
    }
    const wordmark = (await brand.boundingBox())!;
    expect((await search.boundingBox())!.x).toBeGreaterThan(wordmark.x + wordmark.width);
    expect(await nav.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('shows both timeline endpoints and keeps full scan status in Method at 320, 390 and 820 px', async ({ page }) => {
  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: width === 820 ? 1180 : 720 });
    await ready(page, './#/map?y=2020');
    const year = page.getByRole('slider', { name: 'Watch operating year' });
    const endpoints = page.locator('.time-labels span');
    await expect(endpoints).toHaveText([(await year.getAttribute('min'))!, (await year.getAttribute('max'))!]);
    for (const endpoint of await endpoints.all()) await expect(endpoint).toBeInViewport({ ratio: 1 });
    const event = page.locator('.time-event');
    await expect(event).toContainText('last verified');
    expect(await event.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect((await event.boundingBox())!.y).toBeGreaterThan((await endpoints.last().boundingBox())!.y);

    await page.getByRole('link', { name: 'Method', exact: true }).click();
    await expect(page).toHaveURL(/#method$/);
    const method = page.locator('#method');
    await expect(method.getByRole('heading', { name: 'Method', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(method.getByRole('heading', { name: 'Daily scan' })).toBeVisible();
    const scan = method.locator('.scan-line');
    await expect(scan).toContainText('Last successful scan');
    const snapshot = /\d+ sightings? at last scan/;
    const sightings = 'https://github.com/jonaraphael/global-gw-watch/issues?q=is%3Aissue+is%3Aopen+label%3Asighting';
    await expect(scan.getByRole('link', { name: snapshot })).toHaveAttribute('href', sightings);
    await page.getByRole('link', { name: 'Map', exact: true }).click();
    await page.getByRole('tab', { name: 'Probe' }).click();
    await expect(probe(page).getByRole('link', { name: 'Report a sighting ↗' })).toBeInViewport();
  }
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
  await expect(results).toHaveText('No Watches match this search or these filters.');
  await search.press('Enter');
  await expect(realm).toHaveValue('');
  await expect(page.locator('#watch-dam')).toBeFocused();
  await expect(cards).toHaveCount(1);
  await expect(results).toHaveText('1 Watch');
});

test('maps an undated Watch only in a current reference view', async ({ page }) => {
  await page.route(registryRequest, async (route) => {
    const response = await route.fetch();
    const registry = await response.json();
    const watch = registry.watches.find(({ id }: { id: string }) => id === 'mangrove' || id === 'fixture-tidal');
    watch.launched = null;
    await route.fulfill({ response, json: registry });
  });
  await ready(page);
  await page.getByRole('slider', { name: 'Watch operating year' }).press('Home');
  const undated = page.locator('.layer-row').filter({ hasText: 'launch year unverified' }).filter({ has: page.getByRole('button', { name: /^Show only/ }) }).first();
  await undated.getByRole('button', { name: /^Show only/ }).click();
  await expect(page.locator('.single-legend')).toContainText('Undated reference');
  const slider = page.getByRole('slider', { name: 'Watch operating year' });
  await expect(slider).toHaveValue((await slider.getAttribute('max'))!);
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
  await page.clock.install();
  await ready(page);
  await map(page).press('Enter');
  await expect(probe(page).locator('.probe-place')).toBeVisible();
  await page.clock.fastForward(300);
  await expect(page).toHaveURL(/p=106\.7%2C10\.2(?:&|$)/);
  await map(page).dblclick({ position: { x: 290, y: 290 } });
  await expect(page.getByRole('link', { name: 'Map', exact: true })).toHaveAttribute('href', /z=1\.500/);
  await page.clock.fastForward(300);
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

test('keeps the idle globe turning past the first seconds and stops it on drag', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await ready(page);
  const canvas = map(page).locator('canvas').first();
  // The spin once ended after 4.5 s; sample after that point.
  await page.waitForTimeout(5_000);
  const early = await canvas.screenshot();
  await page.waitForTimeout(1_500);
  expect(Buffer.compare(early, await canvas.screenshot())).not.toBe(0);
  expect(await page.evaluate(() => location.hash)).toBe('');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page).toHaveURL(/#\/map\?lon=/);
  await page.waitForTimeout(500);
  const still = await canvas.screenshot();
  await page.waitForTimeout(1_000);
  expect(Buffer.compare(still, await canvas.screenshot())).toBe(0);
});

test('publishes a link-preview image and favicon', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://jonaraphael.com/global-gw-watch/og-image.png');
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  const image = await page.request.get('./og-image.png');
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toBe('image/png');
  const icon = await page.request.get(await page.locator('link[rel="icon"]').getAttribute('href') ?? '');
  expect(icon.status()).toBe(200);
});

test('opens the Watch site from a card map and marks independent projects', async ({ page, context }) => {
  await page.goto('./#/watch/bat');
  const bat = page.locator('#watch-bat');
  await expect(bat).toHaveClass(/\bindependent\b/);
  await expect(bat.locator('.independent-tag')).toHaveText('Independent project');
  await expect(page.locator('#watch-mangrove')).not.toHaveClass(/\bindependent\b/);
  await expect(page.locator('.independent-tag')).toHaveCount(await page.locator('.watch-card.independent').count());
  const visit = await bat.locator('.card-actions a.primary').getAttribute('href');
  const map = bat.locator('a.range-link');
  await expect(map).toHaveAttribute('href', visit!);
  await expect(map).toHaveAttribute('tabindex', '-1');
  await context.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.fulfill({ body: 'stub' }));
  const [opened] = await Promise.all([context.waitForEvent('page'), map.click()]);
  expect(opened.url()).toBe(visit);
  await expect(page.getByText('Mission Control')).toHaveCount(0);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('keeps search usable through the wordmark animation at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install({ time: new Date('2026-12-08T12:00:00Z') });
    await page.clock.pauseAt(new Date('2026-12-08T12:01:00Z'));
    await page.goto('./');
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCount(1);
    const search = page.getByRole('searchbox', { name: 'Search Watches', exact: true });
    const initial = await search.boundingBox();
    const wildcard = heading.locator('.wordmark > span');
    await expect(wildcard).toHaveText('*');
    expect((await wildcard.boundingBox())!.width).toBeGreaterThanOrEqual(7);
    await page.clock.runFor(200); // Let the mounted app register its interval.
    await page.clock.fastForward(450);
    await expect(wildcard).not.toHaveText('*');
    const during = await search.boundingBox();
    expect(during?.width).toBe(initial?.width);
    expect(during!.width).toBeGreaterThanOrEqual(100);
    const shown = [await wildcard.textContent()];
    for (let tick = 0; tick < 9; tick++) {
      // No noun in the cycle is cut off by the fixed-width wordmark.
      expect(await wildcard.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.clock.fastForward(450);
      shown.push(await wildcard.textContent());
    }
    expect(shown).not.toContain('Renewables');
    await expect(wildcard).toHaveText('*');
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
    await page.clock.install();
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
      await page.clock.fastForward(300);
      await expect(page).toHaveURL(new RegExp(`[?&]y=${expectedYear}(?:&|$)`));
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('opens the phone probe tab and exposes the sighting link', async ({ page }) => {
    await ready(page);
    const hint = page.getByText('Tap the globe to see who’s watching', { exact: true });
    await expect(hint).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('tab', { name: 'Layers' })).toHaveAttribute('aria-selected', 'true');
    await map(page).tap();
    await expect(hint).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Probe' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Expand map panels' })).toHaveAttribute('aria-expanded', 'false');
    await expect(probe(page).getByRole('heading', { name: 'Vietnam', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(probe(page).locator('.probe-count')).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Expand map panels' }).tap();
    await expect(probe(page).locator('.probe-list a').first()).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { name: 'Registry', exact: true })).toBeAttached();
    await expect(page.getByText('Get alerts', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Report a sighting ↗' }).first())
      .toHaveAttribute('href', /\?template=sighting\.yml$/);
  });

  test('keeps half the viewport for the first probe at 320 by 640', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await ready(page);
    const globe = map(page);
    await globe.tap();
    expect((await globe.boundingBox())!.height).toBeGreaterThanOrEqual(320);
    const place = probe(page).getByRole('heading', { name: 'Vietnam' });
    const count = probe(page).locator('.probe-count');
    await expect(place).toBeInViewport({ ratio: 1 });
    await expect(count).toBeInViewport({ ratio: 1 });
    const position = (await place.boundingBox())!;
    const total = (await count.boundingBox())!;
    expect(total.x).toBeGreaterThan(position.x + position.width);
    expect(Math.abs(total.y - position.y)).toBeLessThan(5);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.getByRole('button', { name: 'Expand map panels' }).tap();
    await expect(page.getByRole('button', { name: 'Collapse map panels' })).toHaveAttribute('aria-expanded', 'true');
    expect((await probe(page).boundingBox())!.height).toBeGreaterThanOrEqual(320);
  });

  for (const height of [568, 640]) {
    test(`keeps both Unwatched masks and the Method link reachable at 320 by ${height}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height });
      await ready(page, './#/map?m=unwatched');
      const stage = page.locator('.map-stage');
      const strip = stage.locator('.unwatched-legend');
      const layers = page.getByRole('tabpanel', { name: 'Layers' });
      const sheet = layers.locator('.unwatched-sheet');
      await expect(strip).toContainText('No Watch mapped');
      await expect(sheet).toContainText('operating Watches have no map');
      await expect(sheet).toContainText(/is the only Watch mapped over .*% of Earth/);
      await expect(sheet).not.toContainText(/footprints? used|A cell counts for a Watch|Footprint vintages|(?:Includes|Excludes) .*footprints/i);
      await expect(strip.getByRole('link', { name: 'How this is measured' })).toHaveCount(0);
      const all = strip.getByRole('radio', { name: 'All footprints' });
      const data = strip.getByRole('radio', { name: 'Data-derived only' });
      for (const radio of [data, all]) {
        await expect(radio).toBeInViewport({ ratio: 1 });
        await radio.tap();
        await expect(radio).toBeChecked();
        await expect(all).toBeInViewport({ ratio: 1 });
        await expect(data).toBeInViewport({ ratio: 1 });
        await expect(strip.locator('dd')).toHaveText(/^Earth .* · Land .* · Ocean .*%$/);
        const bounds = (await stage.boundingBox())!;
        const readout = (await strip.boundingBox())!;
        expect(readout.x).toBeGreaterThanOrEqual(bounds.x);
        expect(readout.x + readout.width).toBeLessThanOrEqual(bounds.x + bounds.width);
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName,
          { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
        expect(hit).toBe('CANVAS');
      }
      const link = sheet.getByRole('link', { name: 'How this is measured' });
      await expect(link).toHaveAttribute('href', '#method-unwatched');
      await link.tap();
      await expect(page).toHaveURL(/#method-unwatched$/);
      await expect(page.locator('#method-unwatched h3')).toBeInViewport({ ratio: 1 });
    });
  }

  test('allows vertical touch panning on the globe and slider and changes the year on a horizontal drag', async ({ page, context }) => {
    await ready(page);
    const cdp = await context.newCDPSession(page);
    const gesture = async (x: number, y: number, dx: number, dy: number) => {
      await page.evaluate(() => {
        document.body.dataset.touchMoves = '';
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const fraction of [0.05, 0.2, 0.5, 1]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * fraction, y: y + dy * fraction }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await page.evaluate(() => {
      // Observe the app after its handlers run. The compositor can take over a vertical gesture at any point.
      for (const type of ['pointermove', 'touchmove']) {
        window.addEventListener(type, (event) => {
          document.body.dataset.touchMoves += event.defaultPrevented ? '1' : '0';
        }, { passive: true });
      }
    });
    const moves = page.locator('body');
    const year = page.getByRole('slider', { name: 'Watch operating year' });
    const latest = await year.inputValue();
    const canvas = map(page).locator('canvas').last();
    const sliderTouch = page.locator('.slider-touch');
    const url = page.url();
    for (const surface of [canvas, sliderTouch, year]) await expect(surface).toHaveCSS('touch-action', 'pan-y');
    for (const surface of [canvas, sliderTouch]) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const box = (await surface.boundingBox())!;
      await gesture(box.x + box.width / 2, box.y + box.height / 2, 0, -72);
      await expect(moves).toHaveAttribute('data-touch-moves', /^0+$/);
      await expect(page).toHaveURL(url);
      await expect(year).toHaveValue(latest);
    }
    const slider = (await sliderTouch.boundingBox())!;
    const y = slider.y + slider.height / 2;
    const from = slider.x + slider.width - 7;
    const fraction = 0.4;
    const to = slider.x + 7 + (slider.width - 14) * fraction;
    const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, clientY: y, bubbles: true, cancelable: true };
    await sliderTouch.dispatchEvent('pointerdown', { ...pointer, clientX: from });
    await sliderTouch.dispatchEvent('pointermove', { ...pointer, clientX: to });
    await sliderTouch.dispatchEvent('pointerup', { ...pointer, clientX: to });
    const earliest = Number(await year.getAttribute('min'));
    await expect(year).toHaveValue(String(earliest + Math.round((Number(latest) - earliest) * fraction)));
  });
});

test('reads Watches over time by hover and keyboard, then extrapolates to one Watch per human', async ({ page }) => {
  await page.goto('./#registry');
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
  const censusYear = await page.locator('#watch-year').getAttribute('max');
  await expect(chart.locator('.growth-tooltip strong')).toHaveText(new RegExp(`^${censusYear}: \\d+ Watches operating$`));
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
