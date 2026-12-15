import { test, expect } from '@playwright/test';

/**
 * Invite links (fluxplanner.app/?invite=CODE), made in Owner Controls ›
 * Sign-ups. The link opens "Create your account" with the code filled in and
 * says what it gives before the account is made. The perks themselves are the
 * database's job (flux_apply_invite_perks); the preview is stubbed here and
 * nothing signs up.
 */

test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/rpc/flux_invite_preview', async (route) => {
    const code = (route.request().postDataJSON() as { p_code: string }).p_code;
    const body = code === 'LUMEN234'
      ? { valid: true, account_role: 'teacher', roles: [{ name: 'Project Lumen', color: '#7c5cff' }] }
      : { valid: false };
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
});

async function openSignIn(page: import('@playwright/test').Page, query: string) {
  await page.goto('/?e2e=1&scenario=guest' + query);
  await page.waitForFunction(() => typeof (window as any).showLoginScreen === 'function');
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).showLoginScreen());
  await page.locator('#loginUsername').waitFor({ state: 'attached', timeout: 20000 });
}

test('an invite link opens sign-up with the code and says what it gives', async ({ page }) => {
  await openSignIn(page, '&invite=lumen234');
  // The code leaves the address bar, so the link is not copied on by accident.
  expect(await page.evaluate(() => new URLSearchParams(location.search).has('invite'))).toBe(false);
  await expect(page.locator('#loginAuthTitle')).toHaveText('Create your account');
  await expect(page.locator('#loginInviteRow')).toBeVisible();
  await expect(page.locator('#loginInvite')).toHaveValue('LUMEN234');
  await expect(page.locator('#loginInvitePerks')).toHaveText('✓ This invite gives you a teacher account and the Project Lumen role.');

  // Flipping to sign in hides the code; flipping back keeps it.
  await page.evaluate(() => (window as any).toggleAuthMode());
  await expect(page.locator('#loginInviteRow')).toBeHidden();
  await page.evaluate(() => (window as any).toggleAuthMode());
  await expect(page.locator('#loginInviteRow')).toBeVisible();
  await expect(page.locator('#loginInvite')).toHaveValue('LUMEN234');
});

test('a code that does not work says so before the account is made', async ({ page }) => {
  await openSignIn(page, '&invite=NOPE2345');
  await expect(page.locator('#loginInvitePerks')).toContainText('This invite code does not work');
  await page.locator('#loginInvite').fill('LUMEN234');
  await expect(page.locator('#loginInvitePerks')).toContainText('Project Lumen');
});

test('without a link the code box stays out of the way', async ({ page }) => {
  await openSignIn(page, '');
  await expect(page.locator('#loginInviteRow')).toBeHidden();
});
