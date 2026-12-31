import { test, expect, type Page } from '@playwright/test';

/**
 * Switches set on the server reach a signed-in person.
 *
 * This opens the app the way a returning student does, with a saved session,
 * not through ?e2e=1: those scenarios force-load the flags, which is how the
 * app could ignore the server for everyone while the tests stayed green.
 * Every Supabase call is answered here, so nothing reaches production.
 */
const UID = '11111111-1111-4111-8111-111111111111';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function openSignedIn(page: Page, flags: Record<string, boolean> | null) {
  const asked = { n: 0 };
  const exp = Math.floor(Date.now() / 1000) + 36000;
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: UID, role: 'authenticated', aud: 'authenticated', exp })}.c2ln`;
  const user = {
    id: UID, aud: 'authenticated', role: 'authenticated', email: 'flag.test@users.fluxplanner.app',
    user_metadata: { full_name: 'Flag Test' }, app_metadata: { provider: 'email' }, created_at: '2026-01-01T00:00:00Z',
  };
  await page.route('**/*.supabase.co/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (path.endsWith('/rpc/flux_resolve_feature_flags')) {
      asked.n++;
      return flags ? json(flags) : json({ message: 'down' }, 500);
    }
    if (path.endsWith('/auth/v1/user')) return json(user);
    if (path.endsWith('/account-recovery')) return json({ ok: true, email: 'a@example.com', verified: true });
    return json([]);
  });
  await page.addInitScript((session) => {
    localStorage.setItem('sb-lfigdijuqmbensebnevo-auth-token', session);
    localStorage.setItem('flux_onboarded', 'true');
    // A returning student has seen the tour; starting it would leave Settings.
    localStorage.setItem('flux_last_user_id', JSON.stringify('11111111-1111-4111-8111-111111111111'));
    localStorage.setItem('flux_tour_completed', 'true');
    localStorage.setItem('flux_tour_done', 'true');
  }, JSON.stringify({ access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 36000, expires_at: exp, user }));
  await page.goto('/');
  await expect(page.locator('#app')).toHaveClass(/visible/, { timeout: 20_000 });
  await expect.poll(() => asked.n, { timeout: 20_000 }).toBeGreaterThan(0);
  return asked;
}
const flag = (page: Page, key: string) => page.evaluate((k) => (window as any).FluxFeatureFlags.isEnabled(k, false), key);

test('a switch turned off on the server hides the feature', async ({ page }) => {
  await openSignedIn(page, { enable_chat_bots: false, enable_grade_gps: true });
  await expect.poll(() => flag(page, 'enable_grade_gps')).toBe(true); // on there, off in the code
  expect(await flag(page, 'enable_chat_bots')).toBe(false); // off there, on in the code
  await page.evaluate(() => (window as any).nav('settings'));
  // Reminders stays for the calendar file, which no switch controls. The bots go.
  await page.locator('#stab-reminders').click({ timeout: 15_000 });
  const card = page.locator('#fluxRemindersMount');
  await expect(card.locator('[data-rem="calendar-file"]')).toBeVisible();
  await expect(card.locator('[data-rem="discord"], [data-rem="telegram"]')).toHaveCount(0);
});

test('if the server cannot answer, the built-in settings are used and not saved', async ({ page }) => {
  await openSignedIn(page, null);
  await page.evaluate(() => (window as any).nav('settings'));
  await expect(page.locator('#stab-reminders')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /feature_flags_cache/.test(k)
    && localStorage.getItem(k) !== 'null'))).toEqual([]);
});
