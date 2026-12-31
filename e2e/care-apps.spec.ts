import { expect, test, type Page } from '@playwright/test';

/**
 * The health pages (Aorta's blood pressure tracker, Lumen, Synara): records
 * people rely on. Each test pins something that once went wrong.
 * External requests are blocked: nothing reaches an account.
 */
// The service worker would fetch past the stand-ins below.
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
});

const lumen = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => { try { return Array.isArray(JSON.parse(localStorage.getItem(k) || '').meds); } catch { return false; } });
  return JSON.parse(localStorage.getItem(key!) || '{}');
});
async function addLumenMed(page: Page, name: string, time: string | null) {
  await page.locator('nav.tabs button[data-view="meds"]').click();
  await page.locator('#addMed').click();
  await page.locator('#medForm [name="name"]').fill(name);
  if (time) await page.locator('#medTimes input').first().fill(time);
  else await page.locator('#medTimes button').first().click();
  await page.locator('#medDlg button[value="save"]').click();
}

test.describe('Lumen medicines', () => {
  test('a dose taken today stays taken when its time is changed', async ({ page }) => {
    await page.goto('/lumen-companion.html');
    await addLumenMed(page, 'Tamoxifen', '08:00');
    await page.locator('nav.tabs button[data-view="today"]').click();
    await page.locator('#doseList .tick').click();
    await expect(page.locator('#ringSub')).toContainText('1 of 1 taken');
    await page.locator('nav.tabs button[data-view="meds"]').click();
    await page.getByRole('button', { name: 'Edit Tamoxifen' }).click();
    await page.locator('#medTimes input').first().fill('09:30');
    await page.locator('#medDlg button[value="save"]').click();
    await page.locator('nav.tabs button[data-view="today"]').click();
    await expect(page.locator('#ringSub')).toContainText('1 of 1 taken');
  });

  test('editing an "Any time" medicine does not give it a time', async ({ page }) => {
    await page.goto('/lumen-companion.html');
    await addLumenMed(page, 'Vitamin D', null);
    await page.getByRole('button', { name: 'Edit Vitamin D' }).click();
    await page.locator('#medForm [name="dose"]').fill('10 mcg');
    await page.locator('#medDlg button[value="save"]').click();
    // The dialog saves just after it closes.
    await expect.poll(async () => (await lumen(page)).meds[0].dose).toBe('10 mcg');
    expect((await lumen(page)).meds[0].times).toEqual([]);
  });

  test('an edit or a delete survives a change made in another tab meanwhile', async ({ page, context }) => {
    await page.goto('/lumen-companion.html');
    await addLumenMed(page, 'Alpha', '08:00');
    await addLumenMed(page, 'Beta', '09:00');
    const other = await context.newPage();
    await other.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
    await other.goto('/lumen-companion.html');

    await page.getByRole('button', { name: 'Edit Alpha' }).click();
    await page.locator('#medForm [name="dose"]').fill('8 mg');
    await other.locator('#doseList .tick').first().click();
    await expect(page.locator('#ringSub')).toHaveText(/1 of 2 taken/, { useInnerText: false });
    await page.locator('#medDlg button[value="save"]').click();
    await expect.poll(async () => (await lumen(page)).meds.map((m: { name: string; dose: string }) => `${m.name} ${m.dose}`.trim()).sort()).toEqual(['Alpha 8 mg', 'Beta']);

    await page.getByRole('button', { name: 'Edit Alpha' }).click();
    await other.locator('#doseList .tick').first().click();
    await expect(page.locator('#ringSub')).toHaveText(/0 of 2 taken/, { useInnerText: false });
    page.once('dialog', (d) => d.accept());
    await page.locator('#medDel').click();
    await expect.poll(async () => (await lumen(page)).meds.map((m: { name: string }) => m.name)).toEqual(['Beta']);
  });
});

test.describe('Aorta readings', () => {
  const addPerson = async (page: Page) => {
    await page.locator('#personName').fill('Dad');
    await page.locator('#addPersonForm button[type="submit"]').click();
  };

  test('a page left open files the reading under now, not when it was opened', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-09T08:00:00') });
    await page.goto('/aorta.html');
    await addPerson(page);
    await page.clock.fastForward('26:00:00');
    await page.locator('#sys').fill('150');
    await page.locator('#dia').fill('95');
    await expect(page.locator('#when')).toHaveValue('2026-03-10T10:00');
    // A time someone sets is theirs, however long they take.
    await page.locator('#when').fill('2026-03-10T07:15');
    await page.clock.fastForward('02:00');
    await expect(page.locator('#when')).toHaveValue('2026-03-10T07:15');
  });

  test('readings added after sign-out go to the next account', async ({ page }) => {
    // Two fake accounts kept in this browser, in place of the real vault.
    await page.route('**/flux-aorta_vault*', (r) => r.fulfill({ contentType: 'text/javascript', body: `
      const read = (k) => JSON.parse(localStorage.getItem(k) || 'null');
      const who = () => read('test_who');
      window.FluxAortaVault = {
        async account() { return who(); },
        async get() { return read('test_row_' + who().id); },
        async put(data) { localStorage.setItem('test_row_' + who().id, JSON.stringify({ data })); },
        async signOut() { localStorage.setItem('test_who', 'null'); },
      };
      window.dispatchEvent(new Event('flux-aorta-vault'));` }));
    page.on('dialog', (d) => d.accept());
    const signIn = async (id: string) => {
      await page.evaluate((who) => localStorage.setItem('test_who', JSON.stringify({ id: who, name: who })), id);
      await page.reload();
      await expect(page.locator('#account')).toContainText('Saved to your account');
    };
    const saved = (id: string) => page.evaluate((who) => JSON.parse(localStorage.getItem('test_row_' + who) || '{}').data.people.map((x: { name: string }) => x.name), id);

    await page.goto('/aorta.html');
    await signIn('A');
    await addPerson(page);
    await page.locator('[data-act="sign-out"]').click();
    await expect(page.locator('#account')).toContainText('Log in');
    expect(await saved('A')).toEqual(['Dad']);

    await page.locator('#personName').fill('Bobs dad');
    await page.locator('#addPersonForm button[type="submit"]').click();
    await signIn('B');
    expect(await saved('B')).toEqual(['Bobs dad']);
    expect(await saved('A')).toEqual(['Dad']);
  });
});

test('Synara keeps a seizure typed as 0 min 90 sec at its full length', async ({ page }) => {
  await page.goto('/synara.html');
  await page.getByRole('button', { name: 'Look around with example data' }).click();
  await expect(page.locator('#welcome')).toBeHidden();
  await page.goto('/synara.html#/track');
  await page.locator('[data-action="seizure-open"]').last().click();
  await page.locator('#sheet [name="mins"]').fill('0');
  await page.locator('#sheet [name="secs"]').fill('90');
  await page.locator('#sheet [name="notes"]').fill('ninety');
  await page.locator('#sheet .btn-primary[data-action="seizure-save"]').click();
  await expect(page.locator('#sheet')).toBeHidden();
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('synara.v2') || '{}').seizures.find((x: { notes: string }) => x.notes === 'ninety'));
  expect(s.duration).toBe(90);
});
