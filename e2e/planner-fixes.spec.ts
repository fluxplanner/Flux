import { test, expect, type Page } from '@playwright/test';
import { bootSignedIn, type BootTask, type CloudRow } from './helpers';

/**
 * Planner faults found by the full test of 2026-12-30, each one a thing that
 * looked like it worked and did not: an alarm that never rang, a repeat that
 * lost its time, a check-in saved with an older day's mood.
 *
 * Signed in, on a stand-in for the user's row, so the saves and tombstones are
 * the real ones. The clock is pinned to Monday 2026-03-09 at midday.
 */

const MONDAY_NOON = '2026-03-09T12:00:00';

type Task = BootTask & {
  date: string; time?: string; estTime?: number; scope?: string;
  subtasks?: Array<{ text: string; done: boolean }>;
};
type AppWindow = {
  tasks: Task[];
  nav: (id: string) => void;
  parseNLTask: (s: string) => { name: string; date: string; estTime: number };
  toggleTask: (id: number) => void;
  openEdit: (id: number) => void;
  FluxTimeTools: { _state: () => { alarms: Array<{ enabled: boolean; lastFired: string }> }; _fireDue: () => void };
};

const task = (id: number, name: string, date: string, more: Partial<Task> = {}): Task => ({
  id, name, date, subject: '', priority: 'med', type: 'hw', estTime: 30, difficulty: 3, notes: '',
  subtasks: [], done: false, rescheduled: 0, createdAt: 1773000000000, ...more,
});

async function boot(page: Page, opts: { tasks?: Task[]; at?: string; local?: Record<string, unknown>; cloud?: CloudRow } = {}) {
  const tasks = opts.tasks || [];
  await page.clock.install({ time: new Date(opts.at || MONDAY_NOON) });
  await page.setViewportSize({ width: 1280, height: 1000 });
  const row = await bootSignedIn(page, {
    tasks, cloud: { tasks, onboarded: true, ...opts.cloud }, extraLocal: opts.local,
  });
  await page.goto('/');
  await page.waitForSelector('#app.visible', { timeout: 30_000 });
  await expect.poll(() => row.state.firstPullServed).toBe(true);
  await page.waitForTimeout(1200);
  return row;
}

async function go(page: Page, tab: string) {
  await page.evaluate((id) => (window as unknown as AppWindow).nav(id), tab);
  await expect(page.locator(`#${tab}.panel.active`)).toBeVisible();
  await page.waitForTimeout(400);
}

const named = (page: Page, name: string) => page.evaluate(
  (n) => (window as unknown as AppWindow).tasks.filter((t) => t.name === n), name);
const toggle = (page: Page, id: number) => page.evaluate((i) => (window as unknown as AppWindow).toggleTask(i), id);
const stored = <T>(page: Page, key: string) => page.evaluate(
  (k) => JSON.parse(localStorage.getItem(k) || 'null'), key) as Promise<T>;

test.describe('Alarms and stopwatch', () => {
  const alarms = (page: Page) => page.evaluate(() => (window as unknown as AppWindow).FluxTimeTools._state().alarms);
  async function addAlarm(page: Page, time: string) {
    await go(page, 'timer');
    await page.locator('[data-ftt-view=alarms]').click();
    await page.locator('#fttAlTime').fill(time);
    await page.locator('#fluxTimeTools [data-ftt="al-add"]').click();
  }

  test('an alarm set for later today rings today; one already past waits', async ({ page }) => {
    await boot(page);
    await addAlarm(page, '12:20');
    await addAlarm(page, '11:00');
    await page.evaluate(() => (window as unknown as AppWindow).FluxTimeTools._fireDue());
    expect((await alarms(page)).map((a) => a.enabled)).toEqual([true, true]);
    await page.clock.fastForward('21:00');
    // A one-off switches itself off once it has rung.
    await expect.poll(async () => (await alarms(page)).map((a) => a.enabled)).toEqual([false, true]);
  });

  test('switching an alarm off and on again still lets it ring later today', async ({ page }) => {
    await boot(page);
    await addAlarm(page, '12:20');
    const sw = page.locator('#fluxTimeTools [data-ftt="al-toggle"]').first();
    await sw.click();
    await expect.poll(async () => (await alarms(page))[0].enabled).toBe(false);
    await page.locator('#fluxTimeTools [data-ftt="al-toggle"]').first().click();
    await expect.poll(async () => (await alarms(page))[0]).toMatchObject({ enabled: true, lastFired: '' });
  });

  test('full screen shows the newest lap, not the first', async ({ page }) => {
    // 10 s, then 20 s more; newest first, each the total when it was pressed.
    await boot(page, { local: { flux_time_tools_v1: { stopwatch: { startedAt: 0, accumMs: 30_000, laps: [30_000, 10_000] } } } });
    await go(page, 'timer');
    await page.locator('[data-ftt-view=stopwatch]').click();
    await page.locator('#fluxTimeTools button', { hasText: 'Full screen' }).click();
    await expect(page.locator('#fttFsSub')).toHaveText(/^Lap 2 · 0:20/);
  });
});

test.describe('Tasks', () => {
  test('editing sub-tasks keeps each tick with its own step', async ({ page }) => {
    await boot(page, { tasks: [task(1, 'Steps', '2026-03-12', {
      subtasks: [{ text: 'A', done: true }, { text: 'B', done: false }, { text: 'C', done: false }],
    })] });
    const edit = async (lines: string) => {
      await page.evaluate(() => (window as unknown as AppWindow).openEdit(1));
      await page.locator('#editSubtasks').fill(lines);
      await page.locator('#editModal').getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('#editModal')).toBeHidden();
      return (await named(page, 'Steps'))[0].subtasks!.map((s) => s.text + (s.done ? '+' : '-')).join(' ');
    };
    expect(await edit('First\nA\nB\nC')).toBe('First- A+ B- C-');
    expect(await edit('First\nB\nA\nC')).toBe('First- B- A+ C-');
    expect(await edit('First\nB\nA, reworded\nC')).toBe('First- B- A, reworded+ C-');
    expect(await edit('First\nB\nC')).toBe('First- B- C-');
  });

  test('a repeat keeps its time, and tick, untick, tick leaves one copy', async ({ page }) => {
    const row = await boot(page, { tasks: [task(1, 'Practice', '2026-03-09', { recurringType: 'weekly', time: '15:00', scope: 'outside' })] });
    await toggle(page, 1);
    const next = (await named(page, 'Practice')).find((t) => t.id !== 1)!;
    expect(next).toMatchObject({ date: '2026-03-16', time: '15:00', scope: 'outside', done: false });
    await expect.poll(() => row.cloudTask(next.id)?.date, { timeout: 20_000 }).toBe('2026-03-16');

    // Un-ticking takes the copy back, here and in the account.
    await toggle(page, 1);
    expect(await named(page, 'Practice')).toHaveLength(1);
    await expect.poll(() => row.cloudTask(next.id), { timeout: 20_000 }).toBeUndefined();
    await page.waitForTimeout(9000); // a cloud pull must not bring it back
    expect(await named(page, 'Practice')).toHaveLength(1);

    await toggle(page, 1);
    expect((await named(page, 'Practice')).map((t) => t.date).sort()).toEqual(['2026-03-09', '2026-03-16']);
  });

  test('un-ticking leaves a next copy the student edited or finished, and makes no second one', async ({ page }) => {
    await boot(page, { tasks: [
      task(1, 'Edited', '2026-03-09', { recurringType: 'weekly' }),
      task(2, 'Finished', '2026-03-09', { recurringType: 'weekly' }),
    ] });
    await toggle(page, 1);
    await toggle(page, 2);
    const edited = (await named(page, 'Edited')).find((t) => t.id !== 1)!;
    const finished = (await named(page, 'Finished')).find((t) => t.id !== 2)!;
    await page.evaluate((id) => (window as unknown as AppWindow).openEdit(id), edited.id);
    await page.locator('#editDue').fill('2026-03-18');
    await page.locator('#editModal').getByRole('button', { name: 'Save', exact: true }).click();
    await toggle(page, finished.id); // makes 23 March

    for (const id of [1, 2]) { await toggle(page, id); await toggle(page, id); }
    expect((await named(page, 'Edited')).map((t) => t.date).sort()).toEqual(['2026-03-09', '2026-03-18']);
    expect((await named(page, 'Finished')).map((t) => t.date).sort()).toEqual(['2026-03-09', '2026-03-16', '2026-03-23']);
  });

  test('a monthly task on the 31st stays at the end of the month', async ({ page }) => {
    await boot(page, { tasks: [
      task(1, 'Rent', '2026-01-31', { recurringType: 'monthly' }),
      task(2, 'Club', '2026-01-15', { recurringType: 'monthly' }),
    ] });
    const newest = async (name: string) => (await named(page, name)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    for (const want of ['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']) {
      await toggle(page, (await newest('Rent')).id);
      expect((await newest('Rent')).date).toBe(want);
    }
    await toggle(page, 2);
    expect((await newest('Club')).date).toBe('2026-02-15');
  });

  test('the reader: fractions, hours with minutes, and a week from a day', async ({ page }) => {
    await boot(page);
    const cases: Array<[string, { name?: string; date?: string; estTime?: number }]> = [
      ['read 1/2 of chapter 4', { name: 'Read 1/2 of chapter 4', date: '' }],
      ['read 1/2 of chapter 4 due 3/14', { name: 'Read 1/2 of chapter 4', date: '2026-03-14' }],
      ['essay 3/14', { name: 'Essay', date: '2026-03-14' }],
      ['essay due 1/2', { name: 'Essay', date: '2027-01-02' }],
      ['essay 1 hour 30 minutes friday', { name: 'Essay', date: '2026-03-13', estTime: 90 }],
      ['essay 1h 30m', { name: 'Essay', estTime: 90 }],
      ['essay 2 hrs and 5 min', { name: 'Essay', estTime: 125 }],
      ['essay 1.5 hours', { name: 'Essay', estTime: 90 }],
      ['essay 45 min', { name: 'Essay', estTime: 45 }],
      ['report due a week from friday', { name: 'Report', date: '2026-03-20' }],
      ['report due in 2 weeks from tomorrow', { name: 'Report', date: '2026-03-24' }],
      ['report in a week', { name: 'Report', date: '2026-03-16' }],
      ['notes from friday', { date: '2026-03-13' }],
    ];
    const got = await page.evaluate((all) => all.map((s) => (window as unknown as AppWindow).parseNLTask(s)), cases.map(([s]) => s));
    cases.forEach(([input, want], i) => expect(got[i], `"${input}"`).toMatchObject(want));
  });

  test('the New task form takes "a week from friday" as the Friday after', async ({ page }) => {
    await boot(page);
    await page.locator('#dashAddTaskBtn').click();
    await page.locator('#taskName').pressSequentially('Report due a week from friday');
    await expect(page.locator('#taskDate')).toHaveValue('2026-03-20');
    await page.locator('#taskName').press('Enter');
    await expect.poll(async () => (await named(page, 'Report'))[0]?.date).toBe('2026-03-20');
  });
});

test.describe('Calendar events', () => {
  type Event = { id: string | number; title: string; date: string };

  test('an event needs a date, new or edited', async ({ page }) => {
    await boot(page);
    await go(page, 'calendar');
    await page.locator('.cal-day[data-cal-date="2026-03-12"]').click();
    await page.locator('#calAddEventBtn').click();
    await page.locator('#addEventTitle').fill('Dentist');
    await page.locator('#addEventDate').fill('');
    await page.locator('#addEventPrimaryBtn').click();
    await expect(page.locator('body')).toContainText('Pick a date');
    await expect(page.locator('#addEventModal')).toBeVisible();
    expect(await stored<Event[]>(page, 'flux_events') || []).toEqual([]);

    await page.locator('#addEventDate').fill('2026-03-12');
    await page.locator('#addEventPrimaryBtn').click();
    await expect(page.locator('#calDayTasks')).toContainText('Dentist');

    await page.locator('#calDayTasks button[title^="Edit time"]').click();
    await page.locator('#addEventDate').fill('');
    await page.locator('#addEventPrimaryBtn').click();
    await expect(page.locator('#addEventModal')).toBeVisible();
    expect((await stored<Event[]>(page, 'flux_events'))[0].date).toBe('2026-03-12');
  });

  test('an event with a number for an id can be deleted', async ({ page }) => {
    // What the assistant's "Add Event" skill saves.
    const events = [
      { id: 1773072000000.123, title: 'From the assistant', date: '2026-03-12', time: '', notes: '', type: 'event' },
      { id: '1773072000001', title: 'By hand', date: '2026-03-12', time: '', notes: '' },
    ];
    await boot(page, { local: { flux_events: events }, cloud: { events } });
    await go(page, 'calendar');
    await page.locator('.cal-day[data-cal-date="2026-03-12"]').click();
    await page.locator(`#calDayTasks button[onclick*="deleteEvent"][onclick*="${events[0].id}"]`).click();
    await expect(page.locator('#calDayTasks')).not.toContainText('From the assistant');
    await expect(page.locator('#calDayTasks')).toContainText('By hand');
  });
});

test.describe('Focus and mood', () => {
  const log = [{ date: '2026-03-11', mins: 120, subject: '', hour: 15 }, { date: '2026-03-15', mins: 25, subject: '', hour: 9 }];

  test("on a Sunday, the heatmap shows the week ending today and Today's Focus only today", async ({ page }) => {
    await boot(page, { at: '2026-03-15T12:00:00', local: { flux_session_log: log, t_sessions: 9, t_minutes: 400 }, cloud: { sessionLog: log } });
    await go(page, 'timer');
    await expect(page.locator('#focusHeatmap')).toContainText('120m');
    await expect(page.locator('#focusHeatmap')).toContainText('25m');
    await expect(page.locator('#tSessions')).toHaveText('1');
    await expect(page.locator('#tMinutes')).toHaveText('25');
  });

  test('the focus length stays between 1 and 90 minutes', async ({ page }) => {
    await boot(page);
    await go(page, 'timer');
    const work = page.locator('#customWork');
    for (const [typed, field, shown] of [['-5', '1', '01:00'], ['500', '90', '90:00'], ['', '25', '25:00'], ['50', '50', '50:00']]) {
      await work.fill(typed);
      await work.press('Tab');
      await expect(work).toHaveValue(field);
      await expect(page.locator('#tDisplay')).toHaveText(shown);
    }
  });

  test('a check-in needs a mood picked today, not the last one ever picked', async ({ page }) => {
    await boot(page, { local: { flux_mood_today: 1 } });
    await go(page, 'mood');
    await page.getByRole('button', { name: 'Save Check-In' }).click();
    await expect(page.locator('body')).toContainText('Pick how you feel first');
    expect(await stored<unknown[]>(page, 'flux_mood') || []).toEqual([]);
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await page.getByRole('button', { name: 'Save Check-In' }).click();
    await expect.poll(async () => await stored<unknown[]>(page, 'flux_mood')).toMatchObject([{ date: '2026-03-09', mood: 4 }]);
  });
});
