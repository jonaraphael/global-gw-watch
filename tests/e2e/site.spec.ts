import { expect, test, type Page } from '@playwright/test';

const map = (page: Page) => page.getByRole('region', { name: 'Coverage map.', exact: false });
const probe = (page: Page) => page.locator('#map-probe');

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

test.describe('phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('opens the phone probe tab and exposes the alert links', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('tab', { name: 'Layers' })).toHaveAttribute('aria-selected', 'true');
    await map(page).tap();
    await expect(page.getByRole('tab', { name: 'Probe' })).toHaveAttribute('aria-selected', 'true');
    await expect(probe(page)).toContainText('Vietnam');
    await expect(page.getByRole('heading', { name: 'Registry', exact: true })).toBeAttached();
    await page.getByText('Get alerts', { exact: true }).first().click();
    await expect(page.getByRole('link', { name: 'Atom feed →' })).toBeVisible();
    await expect(page.locator('.alerts-panel .scan-line')).toContainText('Last scan:');
  });
});
