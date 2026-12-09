import { test, expect } from '@playwright/test';

/**
 * Settings → Reminders → Discord, as the Flux Discord server's pinned steps
 * describe it: Settings, Reminders, Connect beside Discord, a code for /link,
 * then Check. No switches are set here: it has to be there for everyone.
 */
test('the Discord steps can be followed in Settings', async ({ page }) => {
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxReminders && !!(window as any).currentUser?.id, null, { timeout: 20000 });
  await page.evaluate(() => {
    const sb = (window as any).getSB();
    const rpc = sb.rpc.bind(sb);
    sb.rpc = (name: string, args: unknown) => name === 'flux_new_chat_link_code'
      ? Promise.resolve({ data: 'ABCD2345', error: null }) : rpc(name, args);
    (window as any).nav('settings');
  });
  const tab = page.locator('#stab-reminders');
  await expect(tab).toBeVisible({ timeout: 15000 });
  await tab.click();
  const card = page.locator('#fluxRemindersMount');
  await card.locator('[data-rem="discord"]').click();
  await expect(card).toContainText('/link ABCD2345');
  await expect(card.locator('[data-rem="discord-check"]')).toHaveText('Check');
});
