import { test, expect } from '@playwright/test';

/*
 * The landing page's two 3D scroll effects:
 *   · the Flux loop, a fly-through along the ∞ (public/js/flux-infinity-flight.js)
 *   · the exploded planner, its layers pulled apart (CSS, flux-infinity-flight.css)
 * Both run off flux-scroll-story.js's --p. With reduced motion the loop is a
 * plain list of links instead, and the exploded planner is a still picture.
 */

const scrollInto = (page, sel: string, p: number) => page.evaluate(([sel, p]) => {
  const s = document.querySelector(sel as string) as HTMLElement;
  const top = scrollY + s.getBoundingClientRect().top;
  window.scrollTo({ top: top + (s.offsetHeight - innerHeight) * (p as number), behavior: 'instant' as ScrollBehavior });
}, [sel, p]);

test.describe('Landing 3D', () => {
  test('the loop builds its track and moves the camera as you scroll', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/landing.html');

    const loop = page.locator('.ifl');
    await expect(loop).not.toHaveClass(/is-static/);
    expect(await page.locator('.ifl-seg').count()).toBeGreaterThan(100);
    await expect(page.locator('.ifl-hud button')).toHaveCount(8);

    await scrollInto(page, '.ifl', 0.02);
    await expect.poll(() => page.locator('.ifl-hud button.is-on').textContent()).toBe('Plan');
    const before = await page.locator('.ifl-world').getAttribute('style');

    await scrollInto(page, '.ifl', 0.5);
    await expect.poll(() => page.locator('.ifl-world').getAttribute('style')).not.toBe(before);
    await expect.poll(() => page.locator('.ifl-hud button.is-on').textContent()).not.toBe('Plan');

    // A stop in the list jumps the page to that stop.
    await page.locator('.ifl-hud button', { hasText: 'Graph' }).click();
    await expect.poll(() => page.locator('.ifl-hud button.is-on').textContent()).toBe('Graph');

    // Every app page on the track is a real link.
    const hrefs = await page.locator('.ifl-page').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
    expect(hrefs).toHaveLength(8);
    for (const h of hrefs) expect(h).toBeTruthy();

    expect(errors).toEqual([]);
  });

  test('the exploded planner comes apart as you scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/landing.html');
    const gap = () => page.locator('.fxx-today').evaluate((el) => getComputedStyle(el).transform);
    await scrollInto(page, '.fxx', 0);
    const closed = await gap();
    await scrollInto(page, '.fxx', 0.6);
    await expect.poll(gap).not.toBe(closed);
  });

  test('with reduced motion the loop is a plain list of links', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto('/landing.html');
    await expect(page.locator('.ifl')).toHaveClass(/is-static/);
    await expect(page.locator('.ifl-static a')).toHaveCount(8);
    await expect(page.locator('.ifl-static a').first()).toBeVisible();
    await expect(page.locator('.ifl-world')).toBeHidden();
    await ctx.close();
  });
});
