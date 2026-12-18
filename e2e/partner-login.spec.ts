import { expect, test, type Page } from '@playwright/test';

/**
 * Partner apps sign people up in their own name (public/js/flux-partner-login.js):
 * index.html?for=jrep shows JREP, makes a Flux account, says so, and goes to
 * the portal. Supabase is answered here; no real account is ever made.
 */
const PARTNERS = [
  ['jrep', 'JREP', 'jrep-portal.html'],
  ['synara', 'Synara', 'synara.html'],
  ['aorta', 'Aorta', 'aorta.html'],
  ['lumen', 'Lumen', 'lumen-companion.html'],
] as const;

const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'maya.k@users.fluxplanner.app', user_metadata: { full_name: 'Maya K' }, app_metadata: {}, created_at: '2026-03-09T12:00:00Z' };
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, role: 'authenticated' })}.sig`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user };
};

// The test server drops .html from addresses; GitHub Pages keeps it.
const landed = (file: string) => (url: URL) => url.pathname.replace(/\.html$/, '') === `/${file.replace('.html', '')}`;

async function backend(page: Page, recoveryMs = 0) {
  const seen = { signups: 0, recovery: 0 };
  await page.route(/supabase\.co/, async (route) => {
    const url = route.request().url();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body: unknown) => route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.includes('/auth/v1/signup')) { seen.signups++; return json(session()); }
    if (url.includes('/auth/v1/token')) return json(session());
    if (url.includes('/auth/v1/user')) return json(user);
    if (url.includes('/functions/v1/')) {
      await new Promise((r) => setTimeout(r, recoveryMs));
      seen.recovery++;
      return json({ ok: true, sent: true });
    }
    return json([]);
  });
  // Where they land is the partner page's own business; only the address matters.
  for (const [, , file] of PARTNERS) await page.route(`**/${file}`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'partner page' }));
  return seen;
}

for (const [id, name, file] of PARTNERS) {
  test(`${name}: signing up is in ${name}'s name, then explains the Flux account`, async ({ page }) => {
    const seen = await backend(page, 1500);
    await page.goto(`/?for=${id}&new=1`);
    await expect(page.getByRole('heading', { name: `Sign up for ${name}` })).toBeVisible();
    await expect(page.locator('#top')).toHaveCSS('opacity', '1');
    await expect(page.locator('#loginScreen .lx-topbar')).toBeHidden();
    await expect(page.locator('#loginScreen .lx-name')).toBeHidden();
    await expect(page.getByText('also makes you a free Flux account')).toBeVisible();

    await page.locator('#loginUsername').fill('Maya K');
    await page.locator('#loginPassword').fill('Tangerine-Comet-48');
    await page.locator('#loginPassword2').fill('Tangerine-Comet-48');
    await page.locator('#loginRecoveryEmail').fill('maya@example.com');
    await page.getByRole('button', { name: 'Sign up', exact: true }).click();

    await expect(page.getByRole('heading', { name: `Your ${name} account is ready.` })).toBeVisible();
    await expect(page.getByText('You got a Flux account too')).toBeVisible();
    // The email is still saving, so leaving is held back until it has.
    await expect(page.getByRole('button', { name: 'One moment…' })).toBeDisabled();
    await page.getByRole('button', { name: `Open ${name}` }).click();
    await page.waitForURL(landed(file));
    expect(seen).toEqual({ signups: 1, recovery: 1 });
  });
}

test('logging in goes straight to the app, with no new-account note', async ({ page }) => {
  await backend(page);
  await page.goto('/?for=jrep');
  await expect(page.getByRole('heading', { name: 'Log in to JREP' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign up for JREP' }).click();
  await expect(page.getByRole('heading', { name: 'Sign up for JREP' })).toBeVisible();
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.locator('#loginUsername').fill('Maya K');
  await page.locator('#loginPassword').fill('Tangerine-Comet-48');
  await page.locator('#loginEmailBtn').click();
  await page.waitForURL(landed('jrep-portal.html'));
});

test('the planner keeps its own login, and an unknown partner changes nothing', async ({ page }) => {
  await backend(page);
  for (const path of ['/', '/?for=constructor']) {
    await page.goto(path);
    await expect(page.locator('#loginAuthTitle')).toHaveText('Welcome back', { timeout: 20_000 });
    await expect(page.locator('html')).not.toHaveClass(/partner-login/);
  }
});
