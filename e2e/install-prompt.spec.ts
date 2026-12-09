import { test, expect, devices, type Page } from '@playwright/test';
import { gotoScenario } from './helpers';

/**
 * "Put Flux on your home screen" (public/js/flux-install-prompt.js).
 *
 * Chromium is neither iOS nor able to install from a test, so the device is
 * its user agent, the installed app is navigator.standalone, and Android's
 * install dialog is a beforeinstallprompt event we fire ourselves.
 */
const { defaultBrowserType: _i, ...iphone } = devices['iPhone 13'];
const { defaultBrowserType: _a, ...pixel } = devices['Pixel 7'];
const KEY = 'flux_install_prompt_v1';
const DAY = 86400000;
const card = (page: Page) => page.locator('#fluxInstallCard');

async function open(page: Page, opts: { standalone?: boolean; saved?: unknown } = {}) {
  await page.addInitScript(([key, o]: any) => {
    (window as any).__FLUX_INSTALL_PROMPT_TEST = true;
    if (o.standalone) Object.defineProperty(navigator, 'standalone', { get: () => true });
    if (o.saved && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(o.saved));
  }, [KEY, opts]);
  await gotoScenario(page, 'student-semester');
}
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);

test.describe('iPhone', () => {
  test.use(iphone);

  test('shows the steps, clear of the bottom bar, and Done ends it for good', async ({ page }) => {
    await open(page);
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    await card(page).getByRole('button', { name: 'Show me how' }).tap();
    await expect(card(page).locator('li')).toHaveCount(3);
    await expect(card(page)).toContainText('Add to Home Screen');
    const [c, nav] = [await card(page).boundingBox(), await page.locator('.bottom-nav').boundingBox()];
    expect(c!.y).toBeGreaterThanOrEqual(0);
    expect(c!.y + c!.height).toBeLessThanOrEqual(nav!.y);
    await card(page).getByRole('button', { name: 'Done' }).tap();
    await expect(card(page)).toHaveCount(0);
    expect(await saved(page)).toEqual({ done: true });
  });

  test('Not now is remembered, and after two weeks it asks one last time', async ({ page }) => {
    await open(page, { saved: { no: 1, at: Date.now() - 15 * DAY } });
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    await card(page).getByRole('button', { name: 'Not now' }).tap();
    expect((await saved(page)).no).toBe(2);
    expect(await page.evaluate(() => (window as any).FluxInstallPrompt.wanted())).toBe(false);
  });

  test('stays away within two weeks of Not now', async ({ page }) => {
    await open(page, { saved: { no: 1, at: Date.now() - 3 * DAY } });
    await page.waitForTimeout(8000);
    await expect(card(page)).toHaveCount(0);
  });

  test('never appears in the installed app', async ({ page }) => {
    await open(page, { standalone: true });
    await page.waitForTimeout(8000);
    await expect(card(page)).toHaveCount(0);
  });

  test('waits while something else is open', async ({ page }) => {
    await open(page);
    await page.evaluate(() => (window as any).openMobileSheet());
    await page.waitForTimeout(8000);
    await expect(card(page)).toHaveCount(0);
    await page.evaluate(() => (window as any).FluxOverlays.closeTop());
    await expect(card(page)).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('inside another app', () => {
  test.use({ ...iphone, userAgent: iphone.userAgent + ' Instagram 300.0' });
  test('says to open Safari first', async ({ page }) => {
    await open(page);
    await card(page).getByRole('button', { name: 'Show me how' }).tap({ timeout: 20_000 });
    await expect(card(page).locator('li').first()).toContainText('Safari');
  });
});

test.describe('Android', () => {
  test.use(pixel);

  test('the button opens the real install dialog', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const e: any = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = async () => { (window as any).__prompted = true; };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await card(page).getByRole('button', { name: 'Add Flux' }).tap({ timeout: 20_000 });
    await expect(card(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__prompted)).toBe(true);
    expect(await saved(page)).toEqual({ done: true });
  });

  test('without that dialog, it explains the browser menu', async ({ page }) => {
    await open(page);
    await card(page).getByRole('button', { name: 'Show me how' }).tap({ timeout: 20_000 });
    await expect(card(page)).toContainText('Install app');
  });
});

test('never appears on a computer', async ({ page }) => {
  await open(page);
  await page.waitForTimeout(8000);
  await expect(card(page)).toHaveCount(0);
});
