import { test, expect, type Page } from '@playwright/test';

/**
 * Recovery email and reset-by-email (public/js/flux-recovery.js).
 *
 * The server function is mocked: what it enforces (confirmed addresses only,
 * single-use tokens, the current password) is the function's own business.
 * These tests pin the browser's half — the emailed links, the sign-in screen's
 * "Forgot your password?" button, and the Settings card — and that nothing
 * goes to the network that should not.
 */
const TOKEN = 'A'.repeat(43);
type Call = { action: string; [k: string]: unknown };

async function mockRecovery(page: Page, reply: (c: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  await page.route('**/functions/v1/account-recovery', async (route) => {
    const c = route.request().postDataJSON() as Call;
    calls.push(c);
    const r = reply(c);
    await route.fulfill({ status: r.status ?? 200, contentType: 'application/json', body: JSON.stringify(r.body) });
  });
  return calls;
}

test('a reset link asks for a new password, checks it, and saves it', async ({ page }) => {
  const calls = await mockRecovery(page, (c) => ({ body: { ok: true, username: 'jane.doe', check: !c.password } }));
  await page.goto(`/?e2e=1&scenario=guest#flux-reset=${TOKEN}`);

  const modal = page.locator('#fluxRecoveryModal');
  await expect(modal).toContainText('Choose a new password');
  await expect(modal).toContainText('jane.doe');
  // The token is gone from the address bar before anyone can copy or bookmark it.
  expect(await page.evaluate(() => location.hash)).toBe('');

  await page.fill('#frcPw1', 'Harbor-Lantern-42');
  await page.fill('#frcPw2', 'Harbor-Lantern-43');
  await page.click('#frcSave');
  await expect(page.locator('#frcMsg')).toHaveText('Those two passwords are not the same.');

  await page.fill('#frcPw1', 'short1');
  await page.fill('#frcPw2', 'short1');
  await page.click('#frcSave');
  await expect(page.locator('#frcMsg')).toContainText('at least 8 characters');
  // Neither mistake reached the server: only the link check has been sent.
  expect(calls.filter((c) => c.password)).toHaveLength(0);

  await page.fill('#frcPw1', 'Harbor-Lantern-42');
  await page.fill('#frcPw2', 'Harbor-Lantern-42');
  await page.click('#frcSave');
  await expect(modal).toContainText('Password changed');
  await expect(modal).toContainText('jane.doe');
  expect(calls.at(-1)).toMatchObject({ action: 'confirm_reset', token: TOKEN, password: 'Harbor-Lantern-42' });
});

test('an expired reset link says so and shows no password form', async ({ page }) => {
  await mockRecovery(page, () => ({ status: 400, body: { error: 'This link has expired or was already used. Ask for a new one.', code: 'bad_token' } }));
  await page.goto(`/?e2e=1&scenario=guest#flux-reset=${TOKEN}`);
  await expect(page.locator('#fluxRecoveryModal')).toContainText('This link has expired or was already used');
  await expect(page.locator('#frcPw1')).toHaveCount(0);
});

test('a confirmation link confirms the address', async ({ page }) => {
  const calls = await mockRecovery(page, (c) => ({ body: c.action === 'verify_email' ? { ok: true, email: 'jane@example.com' } : { ok: true } }));
  await page.goto(`/?e2e=1&scenario=guest#flux-verify=${TOKEN}`);
  await expect(page.locator('#fluxRecoveryModal')).toContainText('Email confirmed');
  await expect(page.locator('#fluxRecoveryModal')).toContainText('jane@example.com');
  expect(calls[0]).toMatchObject({ action: 'verify_email', token: TOKEN });
  await page.click('#frcOk');
  await expect(page.locator('#fluxRecoveryModal')).toHaveCount(0);
});

test('an ordinary link to a tab is left alone', async ({ page }) => {
  const calls = await mockRecovery(page, () => ({ body: { ok: true } }));
  await page.goto('/?e2e=1&scenario=guest#flux-reset=short');
  await page.waitForFunction(() => !!(window as any).FluxRecovery);
  await expect(page.locator('#fluxRecoveryModal')).toHaveCount(0);
  expect(calls).toHaveLength(0);
});

/** The sign-in card, on screen and usable. */
async function openLogin(page: Page) {
  await page.goto('/?e2e=1&scenario=guest');
  await page.waitForFunction(() => typeof (window as any).showLoginScreen === 'function');
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).showLoginScreen());
  await page.locator('#loginUsername').waitFor({ state: 'visible', timeout: 20000 });
}

test('"Forgot your password?" has its own step, with Send again and a way back', async ({ page }) => {
  const calls = await mockRecovery(page, () => ({ body: { ok: true } }));
  await openLogin(page);

  await page.fill('#loginUsername', 'Jane Doe');
  await page.click('#loginHelpBtn');
  await expect(page.locator('#loginAuthTitle')).toHaveText('Reset your password');
  await expect(page.locator('#loginPassword')).toBeHidden();
  await expect(page.locator('#forgotUsername')).toHaveValue('Jane Doe'); // not typed twice
  expect(calls).toHaveLength(0); // opening the step sends nothing

  await page.clock.install();
  await page.click('#forgotSendBtn');
  await expect(page.locator('#loginAuthTitle')).toHaveText('Check your email');
  expect(calls).toEqual([{ action: 'request_reset', username: 'jane.doe' }]);
  // Says "if": this screen must not reveal which accounts exist.
  await expect(page.locator('#loginForgotSent')).toContainText('If jane.doe has a confirmed email');
  await expect(page.locator('#loginForgotSent')).toContainText('spam folder');

  // Held for 30 seconds, and gone after the server's three a day.
  const again = page.locator('#forgotAgainBtn');
  for (const total of [2, 3]) {
    await expect(again).toHaveText(/Send again in/); // the wait has begun, not just "Sending…"
    await expect(again).toBeDisabled();
    await page.clock.fastForward(31000);
    await expect(again).toHaveText('Send again');
    await again.click();
    await expect.poll(() => calls.length).toBe(total);
  }
  await expect(again).toHaveText(/No more links today/);
  await page.clock.fastForward(60000);
  await expect(again).toBeDisabled();

  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.locator('#loginAuthTitle')).toHaveText('Welcome back');
  await expect(page.locator('#loginPassword')).toBeVisible();
  await expect(page.locator('#loginForgot')).toBeHidden();
});

test('sign-up ticks off the password rules as you type, and Show reveals it', async ({ page }) => {
  await openLogin(page);
  await expect(page.locator('#loginPwRules')).toBeHidden(); // signing in is not the time
  await expect(page.locator('#loginTerms')).toBeHidden();
  await page.getByRole('button', { name: 'Sign up', exact: true }).click();

  const ok = page.locator('#loginPwRules li.ok');
  await expect(page.locator('#loginPwRules li')).toHaveCount(4);
  await expect(ok).toHaveCount(0);
  await page.fill('#loginPassword', 'harbor');
  await expect(ok).toHaveCount(1);
  await page.fill('#loginPassword', 'Harbor-Lantern-42');
  await expect(ok).toHaveCount(4);

  const pw = page.locator('#loginPassword');
  const show = pw.locator('xpath=..').getByRole('button');
  await expect(pw).toHaveAttribute('type', 'password');
  await show.click();
  await expect(pw).toHaveAttribute('type', 'text');
  await show.click();
  await expect(pw).toHaveAttribute('type', 'password');

  await expect(page.locator('#loginTerms a')).toHaveCount(2);
  await expect(page.locator('#loginTerms')).toBeVisible();
});

test('sign-up refuses to make an account without an email', async ({ page }) => {
  const signups: unknown[] = [];
  await page.route('**/auth/v1/signup**', (route) => { signups.push(1); return route.abort(); });
  await page.goto('/?e2e=1&scenario=guest');
  await page.waitForFunction(() => typeof (window as any).showLoginScreen === 'function');
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).showLoginScreen());
  await page.locator('#loginUsername').waitFor({ state: 'attached', timeout: 20000 });
  await page.evaluate(() => {
    (window as any).toggleAuthMode(); // the screen opens on sign-in
    (document.querySelector('#loginUsername') as HTMLInputElement).value = 'Jane Doe';
    (document.querySelector('#loginPassword') as HTMLInputElement).value = 'Harbor-Lantern-42';
    (document.querySelector('#loginPassword2') as HTMLInputElement).value = 'Harbor-Lantern-42';
    (document.querySelector('#loginRecoveryEmail') as HTMLInputElement).value = '';
    return (window as any).handleEmailAuth();
  });
  await expect(page.locator('#loginAuthError')).toContainText('Add an email address');
  expect(signups).toHaveLength(0);
});

test('Settings: saving a recovery email needs the current password and shows it is waiting', async ({ page }) => {
  const calls = await mockRecovery(page, (c) => {
    if (c.action === 'status') return { body: { ok: true, email: '', verified: false, canSend: true } };
    if (c.action === 'set_email') return { body: { ok: true, email: 'jane@example.com', verified: false, sent: true } };
    return { body: { ok: true, email: '', verified: false } };
  });
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.email, null, { timeout: 20000 });

  await page.evaluate(() => { (document.querySelector('#recEmail') as HTMLInputElement).value = 'jane@example.com'; });
  await page.evaluate(() => (window as any).FluxRecovery.save());
  await expect(page.locator('#recMsg')).toHaveText('Type your current password too, so we know it is you.');
  expect(calls.filter((c) => c.action === 'set_email')).toHaveLength(0);

  await page.evaluate(() => { (document.querySelector('#recPassword') as HTMLInputElement).value = 'Current-Pass-9'; });
  await page.evaluate(() => (window as any).FluxRecovery.save());
  await expect(page.locator('#recMsg')).toHaveText('Check jane@example.com and click the link to confirm it. If it is not in your inbox, look in your spam folder.');
  await expect(page.locator('#recStatus')).toContainText('Waiting for you to click the link sent to jane@example.com');
  expect(calls.find((c) => c.action === 'set_email')).toMatchObject({ email: 'jane@example.com', password: 'Current-Pass-9' });
  // The password is not left sitting in the field.
  expect(await page.evaluate(() => (document.querySelector('#recPassword') as HTMLInputElement).value)).toBe('');
  // The email is required, so there is no way to remove it.
  await expect(page.locator('#recRemoveBtn')).toHaveCount(0);
});

test('an account with no email is asked for one on open', async ({ page }) => {
  let saved = '';
  const calls = await mockRecovery(page, (c) => {
    if (c.action === 'status') return { body: { ok: true, email: saved, verified: false, canSend: true } };
    if (c.action === 'set_email') { saved = String(c.email); return { body: { ok: true, email: saved, verified: false, sent: true } }; }
    return { body: { ok: true } };
  });
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  // The e2e scenario signs in without handleSignedIn, which is what calls this.
  await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.id, null, { timeout: 20000 });
  await page.evaluate(() => (window as any).FluxRecovery.promptIfMissing((window as any).currentUser.id));
  const modal = page.locator('#fluxRecoveryModal');
  await expect(modal).toContainText('Add an email to your account', { timeout: 20000 });

  await page.fill('#frcEmail', 'not-an-email');
  await page.fill('#frcPw', 'Current-Pass-9');
  await page.click('#frcSave');
  await expect(page.locator('#frcMsg')).toHaveText('Type a real email address.');
  expect(calls.filter((c) => c.action === 'set_email')).toHaveLength(0);

  await page.fill('#frcEmail', 'jane@example.com');
  await page.click('#frcSave');
  await expect(modal).toContainText('We sent a link to jane@example.com');
  expect(calls.find((c) => c.action === 'set_email')).toMatchObject({ email: 'jane@example.com', password: 'Current-Pass-9' });
});

test('Later closes the email question and it stays closed for a week', async ({ page }) => {
  let email = '';
  await mockRecovery(page, () => ({ body: { ok: true, email, verified: false, canSend: true } }));
  const open = async () => {
    await page.goto('/?e2e=1&scenario=teacher-workflow');
    await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.id, null, { timeout: 20000 });
    await page.evaluate(() => (window as any).FluxRecovery.promptIfMissing((window as any).currentUser.id));
  };
  const modal = page.locator('#fluxRecoveryModal');
  await open();
  await page.locator('#frcLater').click({ timeout: 20000 });
  await expect(modal).toHaveCount(0);
  await open();
  await page.waitForTimeout(5000);
  await expect(modal).toHaveCount(0);
  // An email added in Settings meanwhile still has to be confirmed.
  email = 'jane@example.com';
  await open();
  await expect(page.locator('#fluxConfirmEmailBar')).toContainText('jane@example.com', { timeout: 20000 });
});

test('an account that already has an email is not asked', async ({ page }) => {
  const calls = await mockRecovery(page, () => ({ body: { ok: true, email: 'jane@example.com', verified: true, canSend: true } }));
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.id, null, { timeout: 20000 });
  await page.evaluate(() => (window as any).FluxRecovery.promptIfMissing((window as any).currentUser.id));
  await expect.poll(() => calls.filter((c) => c.action === 'status').length, { timeout: 20000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(page.locator('#fluxRecoveryModal')).toHaveCount(0);
});

/** Sign-up starts the prompt's timer, then saves the address it was given. */
async function justSignedUp(page: Page) {
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.id, null, { timeout: 20000 });
  await page.evaluate(() => {
    const w = window as any;
    w.FluxRecovery.promptIfMissing(w.currentUser.id);
    w.__save = w.FluxRecovery.setAfterSignup('jane@example.com', 'Harbor-Lantern-42').then((r: unknown) => { w.__saved = r; });
  });
}

test('someone who gave an email at sign-up is not asked again while it is still saving', async ({ page }) => {
  let saved = '';
  await page.route('**/functions/v1/account-recovery', async (route) => {
    const c = route.request().postDataJSON() as Call;
    if (c.action === 'set_email') {
      await new Promise((r) => setTimeout(r, 7000)); // slower than the prompt's delay, as it is live
      saved = String(c.email);
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, email: saved, verified: false, sent: true }) });
  });
  await justSignedUp(page);
  await page.waitForTimeout(5500);
  await expect(page.locator('#fluxRecoveryModal')).toHaveCount(0);
  await page.waitForFunction(() => !!(window as any).__saved);
  await page.waitForTimeout(1500);
  await expect(page.locator('#fluxRecoveryModal')).toHaveCount(0);
});

test('if sign-up could not save the email, the prompt already has it filled in', async ({ page }) => {
  await mockRecovery(page, (c) => c.action === 'set_email'
    ? { status: 500, body: { error: 'Could not save that address.' } }
    : { body: { ok: true, email: '', verified: false, canSend: true } });
  await justSignedUp(page);
  await expect(page.locator('#frcEmail')).toHaveValue('jane@example.com', { timeout: 20000 });
});

/** Open the planner as someone whose address is saved but not confirmed. */
async function unconfirmed(page: Page, extra: (c: Call) => { status?: number; body: unknown } | null = () => null) {
  const st = { verified: false };
  const calls = await mockRecovery(page, (c) => extra(c) ?? { body: { ok: true, email: 'jane@example.com', verified: st.verified, canSend: true } });
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.id, null, { timeout: 20000 });
  await page.evaluate(() => (window as any).FluxRecovery.promptIfMissing((window as any).currentUser.id));
  await expect(page.locator('#fluxConfirmEmailBar')).toContainText('jane@example.com', { timeout: 20000 });
  return { calls, st };
}

test('an unconfirmed email shows a reminder that can send the link again', async ({ page }) => {
  const { calls, st } = await unconfirmed(page, (c) => c.action === 'resend_verify'
    ? { body: { ok: true, email: 'jane@example.com', verified: false, sent: true } } : null);
  await page.click('#frcBarSend');
  await expect(page.locator('#frcBarMsg')).toContainText('Sent to jane@example.com');
  await expect(page.locator('#frcBarSend')).toBeDisabled();
  expect(calls.filter((c) => c.action === 'resend_verify')).toEqual([{ action: 'resend_verify' }]);

  // Confirmed in another tab: the bar goes when they come back to this one.
  st.verified = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#fluxConfirmEmailBar')).toHaveCount(0);
});

test('the reminder can change a mistyped email, or be closed for now', async ({ page }) => {
  await unconfirmed(page);
  await page.click('#frcBarChange');
  await expect(page.locator('#fluxRecoveryModal')).toContainText('Change your email');
  await expect(page.locator('#frcEmail')).toHaveValue('jane@example.com');
  await page.click('#frcCancel');
  await expect(page.locator('#fluxRecoveryModal')).toHaveCount(0);
  await page.click('#frcBarClose');
  await expect(page.locator('#fluxConfirmEmailBar')).toHaveCount(0);
});

test('changing the password in Settings asks the server to email a notice', async ({ page }) => {
  const calls = await mockRecovery(page, () => ({ body: { ok: true, email: 'jane@example.com', verified: true, canSend: true } }));
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxRecovery && !!(window as any).currentUser?.email, null, { timeout: 20000 });
  await page.evaluate(() => {
    const auth = (window as any).getSB().auth;
    auth.signInWithPassword = async () => ({ data: {}, error: null });
    auth.updateUser = async () => ({ data: {}, error: null });
    const set = (id: string, v: string) => { (document.getElementById(id) as HTMLInputElement).value = v; };
    set('pwCurrent', 'Current-Pass-9'); set('pwNew', 'Harbor-Lantern-42'); set('pwNew2', 'Harbor-Lantern-42');
    return (window as any).fluxChangePassword();
  });
  await expect.poll(() => calls.filter((c) => c.action === 'password_changed').length).toBe(1);
  // The notice request never carries the password.
  expect(JSON.stringify(calls)).not.toContain('Harbor-Lantern-42');
});
