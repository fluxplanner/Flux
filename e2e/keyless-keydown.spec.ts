import { test, expect } from '@playwright/test';

/*
 * Chrome's password and address autofill fires a plain `keydown` Event that
 * has no `key` at all. The shortcut handlers used to call e.key.toLowerCase()
 * on it, which threw "Cannot read properties of undefined (reading
 * 'toLowerCase')" on every autofill: 21 reports from real users in Dec 2026.
 */

for (const path of ['/?e2e=1&scenario=guest', '/pixel.html']) {
  test(`a keydown with no key does not throw on ${path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(path);
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      for (const target of [document, window, document.body]) {
        target.dispatchEvent(new Event('keydown', { bubbles: true }));
      }
    });
    await page.waitForTimeout(200);
    expect(errors.filter((m) => /toLowerCase|reading 'key'/.test(m))).toEqual([]);
  });
}
