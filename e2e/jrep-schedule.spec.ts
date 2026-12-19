import { test, expect, type Page } from '@playwright/test';

/**
 * The JREP portal's schedule: people whose role can edit it change it in the
 * portal, and "Coming up" follows. A fake vault stands in for the database;
 * who may write is enforced there (migration 20261218190000_jrep_schedule).
 */
async function portal(page: Page, editor: boolean) {
  await page.clock.setFixedTime(new Date('2027-01-18T10:00:00'));
  await page.addInitScript((isEditor) => {
    (window as any).__FLUX_APP_VIS_TEST = true;
    const db: any = {
      cycle: { name: 'Cycle 01', start_date: '2027-02-01', is_final: false },
      events: [
        { id: 'e1', title: 'Kickoff', kind: 'workshop', date: '2027-02-01', start_time: '18:00', end_time: '19:00', class_id: null },
        { id: 'e2', title: 'Life check-in', kind: 'checkin', date: '2027-02-02', start_time: '16:30', end_time: '17:15', class_id: 'life' },
        { id: 'e3', title: 'Economics check-in', kind: 'checkin', date: '2027-02-04', start_time: '16:30', end_time: '17:15', class_id: 'economics' },
      ],
    };
    (window as any).__db = db;
    const copy = (x: unknown) => JSON.parse(JSON.stringify(x));
    const sorted = () => db.events.sort((a: any, b: any) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
    (window as any).FluxJrepVault = {
      account: async () => ({ id: 'u1', name: 'Sam Lee' }),
      schedule: async () => copy({ cycle: db.cycle, events: sorted() }),
      load: async () => copy({
        me: { director: false, mentor: false, editor: isEditor },
        classes: isEditor ? [] : [{ id: 'life', name: 'Life Sciences & Health', code: 'abc234' }],
        members: isEditor ? [] : [{ class_id: 'life', user_id: 'u1', role: 'student', name: 'Sam Lee', grade: '7' }],
        posts: [], comments: [], assignments: [], submissions: [], cycle: db.cycle, events: sorted(),
      }),
      saveEvent: async (e: any) => {
        if (e.id) Object.assign(db.events.find((x: any) => x.id === e.id), e);
        else db.events.push({ ...e, id: 'n' + db.events.length });
      },
      removeEvent: async (id: string) => { db.events = db.events.filter((x: any) => x.id !== id); },
      setCycle: async (c: any) => {
        const days = (Date.parse(c.start) - Date.parse(db.cycle.start_date)) / 864e5;
        db.cycle = { name: c.name, start_date: c.start, is_final: c.final };
        if (c.move) db.events.forEach((e: any) => { e.date = new Date(Date.parse(e.date) + days * 864e5).toISOString().slice(0, 10); });
      },
      signOut: async () => true,
    };
  }, editor);
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '[]' }));
  await page.goto('/jrep-portal.html');
  await expect(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
}
const comingUp = (page: Page) => page.locator('aside .list').last();

test('a student sees their own events and no edit buttons', async ({ page }) => {
  await portal(page, false);
  await expect(comingUp(page)).toContainText('Kickoff');
  await expect(comingUp(page)).toContainText('Life check-in');
  await expect(comingUp(page)).not.toContainText('Economics check-in');
  await expect(page.locator('[data-act="new-event"], [data-act="edit-event"], a[href="#/manage"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/manage'; });
  await expect(page.getByRole('heading', { name: 'Edit schedule' })).toHaveCount(0);
});

test('an editor changes, adds and deletes events from Coming up', async ({ page }) => {
  await portal(page, true);
  await comingUp(page).getByText('Kickoff').click();
  await page.getByLabel('Name').fill('Opening night');
  await page.getByLabel('Day').fill('2027-01-30');
  await page.getByLabel('To', { exact: true }).fill('17:00');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#toast')).toContainText('end after it starts');
  await page.getByLabel('To', { exact: true }).fill('20:30');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(comingUp(page)).toContainText('Opening night');
  await expect(comingUp(page)).toContainText('Jan 30');

  await page.locator('[data-act="new-event"]').click();
  await page.getByLabel('Name').fill('Guest <b>speaker</b>');
  await page.getByLabel('Day').fill('2027-01-20');
  await page.getByLabel('From').fill('');
  await page.getByLabel('To', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(comingUp(page).locator('.li').first()).toContainText('Guest <b>speaker</b>');
  await expect(comingUp(page).locator('.li').first()).toContainText('All day');

  await comingUp(page).getByText('Opening night').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(comingUp(page)).not.toContainText('Opening night');
  const agenda = await page.evaluate(() => JSON.parse(localStorage.getItem('flux_jrep_agenda') || '{}'));
  expect(agenda.tracks).toBe('all');
  expect(agenda.items.map((x: { title: string }) => x.title)).toEqual(['Guest <b>speaker</b>', 'Life check-in', 'Economics check-in']);
});

test('moving the first day moves every event', async ({ page }) => {
  await portal(page, true);
  await page.goto('/jrep-portal.html#/manage');
  await page.getByLabel('First day', { exact: true }).fill('2027-03-01');
  await page.getByLabel(/Dates are final/).check();
  await page.getByRole('button', { name: 'Save cycle' }).click();
  await expect(page.getByRole('heading', { name: 'March 2027' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(comingUp(page)).toContainText('Mar 1');
  await expect(page.locator('.hero-strip')).toContainText('Monday, March 1');
});

test('the cycle is eight weeks, and a meeting with no time yet says so', async ({ page }) => {
  await portal(page, false);
  await page.evaluate(() => {
    const db = (window as any).__db;
    db.cycle.start_date = '2027-02-06';
    db.events = [{ id: 'c', title: 'JREP Conference', kind: 'conference', date: '2027-03-27', start_time: '', end_time: '', class_id: null }];
  });
  await page.clock.setFixedTime(new Date('2027-03-25T10:00:00'));
  await page.reload();
  // The reload starts a fresh fake database, so put the dates back first.
  await page.evaluate(() => {
    const db = (window as any).__db;
    db.cycle.start_date = '2027-02-06';
    db.events = [{ id: 'c', title: 'JREP Conference', kind: 'conference', date: '2027-03-27', start_time: '', end_time: '', class_id: null }];
  });
  await page.locator('[data-act="refresh"]').first().click();
  await expect(page.locator('.hero-strip')).toContainText('Week 8 of 8 · Present');
  await expect(page.locator('.weeks i')).toHaveCount(8);
  await expect(comingUp(page)).toContainText('Time to be announced');
});

test('a student with the portal open sees a change by itself', async ({ page }) => {
  await page.clock.install();
  await portal(page, false);
  await page.evaluate(() => { (window as any).__db.events[0].title = 'Kickoff, new room'; });
  await page.clock.runFor(61000);
  await expect(comingUp(page)).toContainText('Kickoff, new room');
});

test('the planner swaps in the new events and keeps deadlines', async ({ page }) => {
  await page.goto('/?e2e=1&scenario=teacher-workflow');
  await page.waitForFunction(() => !!(window as any).FluxJrepLink && !!(window as any).FluxE2e?.getMockClient?.());
  const items = await page.evaluate(async () => {
    const w = window as any;
    localStorage.setItem('flux_jrep_agenda', JSON.stringify({ v: 1, tracks: ['life'], items: [
      { date: '2027-02-01', time: '18:00', title: 'Old', kind: 'event', href: 'jrep-portal.html#/schedule' },
      { date: '2027-02-05', time: '', title: 'Abstract due', kind: 'due', href: 'jrep-portal.html#/class/life' }] }));
    const sb = w.FluxE2e.getMockClient(), from = sb.from;
    sb.auth.getSession = async () => ({ data: { session: { user: { id: 'u1' } } } });
    const q: any = { select: () => q, gte: () => q, order: () => q, limit: async () => ({ data: [
      { title: 'New', date: '2027-02-03', start_time: '17:00:00', end_time: null, class_id: null },
      { title: 'Other track', date: '2027-02-03', start_time: null, end_time: null, class_id: 'economics' }], error: null }) };
    sb.from = (t: string) => (t === 'jrep_events' ? q : from.call(sb, t));
    await w.FluxJrepLink.pull();
    return JSON.parse(localStorage.getItem('flux_jrep_agenda') || '{}').items.map((x: any) => [x.title, x.date, x.time]);
  });
  expect(items).toEqual([['New', '2027-02-03', '17:00'], ['Abstract due', '2027-02-05', '']]);
});
