import { expect, test } from '@playwright/test';
import { bootSignedIn, BOOT_UID } from './helpers';

/*
 * Professional development entries. The form sent a column and a type the
 * table does not have, so the database refused every entry. The stand-in
 * table below has the columns and types of the real one
 * (20260518220000_staff_platform_v1.sql) and refuses the same things.
 */
const COLUMNS = ['id', 'user_id', 'title', 'provider', 'pd_type', 'hours', 'status', 'start_date', 'end_date', 'notes', 'certificate_url', 'created_at'];
const TYPES = ['course', 'workshop', 'conference', 'certification', 'book', 'webinar', 'other'];

test('a professional development entry is saved and listed', async ({ page }) => {
  const rows: any[] = [];
  await bootSignedIn(page, { tasks: [], cloud: { tasks: [], onboarded: true, syncCas: 1 } });
  await page.context().route(/\/rest\/v1\/(user_roles|professional_development)/, async (route) => {
    const req = route.request();
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.url().includes('user_roles')) {
      const row = { user_id: BOOT_UID, role: 'teacher', display_name: 'Boot Teacher' };
      return json(single ? row : [row]);
    }
    if (req.method() !== 'POST') return json(rows);
    const row = JSON.parse(req.postData() || '{}');
    const unknown = Object.keys(row).find((k) => !COLUMNS.includes(k));
    if (unknown) return json({ code: 'PGRST204', message: `Could not find the '${unknown}' column` }, 400);
    if (!TYPES.includes(row.pd_type)) return json({ code: '23514', message: 'violates check constraint' }, 400);
    rows.unshift({ id: String(rows.length + 1), ...row });
    return json([], 201);
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).FluxSync?.status?.().pushIntervalActive);
  await page.evaluate(() => { (window as any).nav('staffPD'); return (window as any).FluxStaffPlatform.renderPDPanel(); });

  const add = async (title: string, type: string, status: string, day: string) => {
    await page.locator('#pdAdd').click();
    await page.locator('#pd_title').fill(title);
    await page.locator('#pd_type').selectOption(type);
    await page.locator('#pd_status').selectOption(status);
    await page.locator('#pd_date').fill(day);
    await page.locator('#pd_go').click();
    await expect(page.locator('#pdModalRoot')).toHaveCount(0);
  };
  await add('First aid', 'course', 'completed', '2027-01-12');
  await add('Watched Year 9 maths', 'observation', 'planned', '2027-02-03');
  const panel = page.locator('#staffPD');
  await expect(panel).toContainText('First aid');
  await expect(panel).toContainText('2027-01-12');
  await expect(panel).toContainText('Peer observation');
  await expect(panel).toContainText('2027-02-03');
  expect(rows.map((r) => [r.start_date ?? null, r.end_date ?? null])).toEqual([['2027-02-03', null], [null, '2027-01-12']]);
});
