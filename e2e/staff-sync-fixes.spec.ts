/*
 * Sign-out, device clearing, unsent changes, first-time setup and the staff
 * cards. Everything runs against a stand-in Supabase in the browser; nothing
 * leaves the machine. Each test failed on the version before the fix unless it
 * says it guards one.
 */
import { test, expect, type Page, type Route } from '@playwright/test';
import { bootSignedIn as boot0, BOOT_UID, gotoScenario } from './helpers';

test.describe.configure({ timeout: 90_000 });

/** bootSignedIn, whose one-time seed also stays one-time when the app empties sessionStorage on signing out. */
async function bootSignedIn(page: Page, opts: Parameters<typeof boot0>[1]) {
  await page.addInitScript(() => {
    const clear = Storage.prototype.clear;
    Storage.prototype.clear = function () {
      const n = this === window.sessionStorage ? this.getItem('__fluxBootLoads') : null;
      clear.call(this);
      if (n) this.setItem('__fluxBootLoads', n);
    };
  });
  return boot0(page, opts);
}

const task = (id: number, name: string) => ({ id, name, done: false, date: '2027-01-15', updatedAt: 1000 });
const event = (id: number, title: string) => ({ id, title, date: '2027-01-20' });
const AUTH_KEY = 'sb-lfigdijuqmbensebnevo-auth-token';

/** Loads the planner and waits until its first pull is in and a push may go out. */
async function open(page: Page, url = '/') {
  await page.goto(url);
  await page.waitForFunction(() => (window as any).FluxSync?.status?.().lastSyncedAt > 0 || document.querySelector('#app.visible'));
  await synced(page);
  // The last step of signing in; before it the app may still move to its home page.
  await page.waitForFunction(() => (window as any).FluxSync.status().pushIntervalActive);
}
async function synced(page: Page) {
  await page.waitForFunction(async () => {
    const S = (window as any).FluxSync;
    if (!S?.status().signedIn) return false;
    await S.pull(); await S.push();
    const s = S.status();
    return !s.failed && !s.inFlight;
  }, undefined, { timeout: 30_000, polling: 300 });
}
/** Answers each dialog in turn and keeps what it said. */
function answer(page: Page, replies: (string | boolean)[]) {
  const said: string[] = [];
  page.on('dialog', async (d) => {
    said.push(d.message());
    const r = replies.shift();
    if (r === false) await d.dismiss();
    else await d.accept(typeof r === 'string' ? r : undefined);
  });
  return said;
}
/** From now on (while on() is true) Supabase cannot be reached, or never answers. */
async function cut(page: Page, how: 'abort' | 'hang' = 'abort') {
  const state = { on: true };
  await page.context().route(/\.supabase\.co/, (route) => {
    if (!state.on) return route.fallback();
    if (how === 'abort') return route.abort();
    return undefined;                        // never answered
  });
  return state;
}
const addEvent = (page: Page, e: unknown) => page.evaluate((ev) => {
  const x = window as any;
  x.save('flux_events', [...x.load('flux_events', []), ev]);
  x.syncKey('events');
}, e);
const localEvents = (page: Page) => page.evaluate(() => (window as any).load('flux_events', []).map((e: any) => e.title));

const CLOUD = () => ({
  tasks: [task(1, 'Essay'), task(2, 'Lab report')], onboarded: true, syncCas: 1,
  events: [event(1, 'Concert')], colleges: [{ id: 5, name: 'Rice' }], habits: [{ id: 7, name: 'Read' }],
});
const titles = (row: any) => (row.events || []).map((e: any) => e.title);

test.describe('S1 Clear device', () => {
  test('sends no emptiness up, signs out, and signing in brings everything back', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const session = await page.evaluate((k) => localStorage.getItem(k), AUTH_KEY);
    answer(page, ['DELETE']);
    await page.evaluate(() => { const x = window as any; x.syncKey('tasks'); x.syncKey('events'); void x.clearCache(); });
    await expect(page.locator('#loginScreen')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(3500);          // longer than the push timer
    expect((boot.state.cloud.tasks || []).map((t) => t.id)).toEqual([1, 2]);
    expect(titles(boot.state.cloud)).toEqual(['Concert']);
    expect((boot.state.cloud.colleges as any[]).length).toBe(1);
    const left = await page.evaluate(() => Object.keys(localStorage));
    expect(left.filter((k) => k.startsWith('sb-') || k === 'tasks' || k === 'flux_events')).toEqual([]);

    await page.evaluate(([k, s]) => localStorage.setItem(k!, s!), [AUTH_KEY, session]);
    await open(page);
    expect(await localEvents(page)).toEqual(['Concert']);
    expect(await page.evaluate(() => (window as any).getCloudPayload().tasks.map((t: any) => t.name))).toEqual(['Essay', 'Lab report']);
    expect((boot.state.cloud.habits as any[]).length).toBe(1);
  });

  test('a second open tab does not send the emptiness either', async ({ page, context }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const second = await context.newPage();
    await open(second);
    answer(page, ['DELETE']);
    await page.bringToFront();
    await page.evaluate(() => { void (window as any).clearCache(); });
    await expect(page.locator('#loginScreen')).toBeVisible({ timeout: 20_000 });
    await expect(second.locator('#loginScreen')).toBeVisible({ timeout: 20_000 });
    await second.waitForTimeout(3500);
    await second.close({ runBeforeUnload: true });
    expect((boot.state.cloud.tasks || []).map((t) => t.id)).toEqual([1, 2]);
    expect(titles(boot.state.cloud)).toEqual(['Concert']);
    expect((boot.state.cloud.colleges as any[]).length).toBe(1);
  });

  test('storage emptied under a tab: neither its timer, a queued save nor closing sends that', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    await page.evaluate(() => {
      localStorage.clear();
      (window as any).syncKey('events');
      window.dispatchEvent(new Event('pagehide'));
    });
    await page.waitForTimeout(4000);
    expect(titles(boot.state.cloud)).toEqual(['Concert']);
  });

  test('unsaved changes are named first, and Cancel clears nothing', async ({ page }) => {
    await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    await cut(page);
    await addEvent(page, event(2, 'Offline trip'));
    const said = answer(page, ['DELETE', false]);
    await page.evaluate(() => (window as any).clearCache());
    expect(said[1]).toContain('Calendar events');
    expect(await localEvents(page)).toEqual(['Concert', 'Offline trip']);
    expect(await page.evaluate(() => (window as any).FluxSync.status().signedIn)).toBe(true);
  });
});

test.describe('S2 changes that had not gone up when the page closed', () => {
  test('survive a reload and upload, beside what other devices did', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const net = await cut(page);
    await addEvent(page, event(2, 'Offline trip'));
    await page.waitForTimeout(400);
    boot.writeElsewhere((row) => ({
      ...row,
      tasks: (row.tasks || []).filter((t) => t.id !== 2),
      listTombstones: { tasks: { 'i:2': Date.now(), 2: Date.now() } },
      colleges: [{ id: 5, name: 'Rice' }, { id: 6, name: 'Baylor' }],
    }));
    net.on = false;
    await page.reload();
    await synced(page);
    expect(await localEvents(page)).toEqual(['Concert', 'Offline trip']);
    await expect.poll(() => titles(boot.state.cloud)).toEqual(['Concert', 'Offline trip']);
    expect((boot.state.cloud.colleges as any[]).map((c) => c.name)).toEqual(['Rice', 'Baylor']);   // newer there, kept
    expect((boot.state.cloud.tasks || []).map((t) => t.id)).toEqual([1]);                          // deleted there, stays deleted
    await expect.poll(() => page.evaluate(() => localStorage.getItem('flux_sync_unsynced_v1'))).toBeNull();
  });

  test('survive two reloads offline', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const net = await cut(page);
    await addEvent(page, event(2, 'Offline trip'));
    await page.reload();
    await page.waitForFunction(() => (window as any).FluxSync?.status().signedIn);
    await page.waitForTimeout(3000);
    net.on = false;
    await page.reload();
    await synced(page);
    await expect.poll(() => titles(boot.state.cloud)).toEqual(['Concert', 'Offline trip']);
  });

  test('guard: an old copy never replaces the same field changed elsewhere, nor brings back what was deleted there', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const net = await cut(page);
    await addEvent(page, event(2, 'Offline trip'));
    await page.waitForTimeout(400);
    boot.writeElsewhere((row) => ({ ...row, events: [event(3, 'Moved concert')] }));
    net.on = false;
    await page.reload();
    await synced(page);
    expect(titles(boot.state.cloud)).toEqual(['Moved concert']);
    expect(await localEvents(page)).toEqual(['Moved concert']);
  });

  test('a push that landed without an answer does not cost the next edit', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    let lose = true;
    await page.context().route(/\/rest\/v1\/user_data/, async (route: Route) => {
      if (!lose) return route.fallback();
      if (route.request().method() === 'PATCH') {
        const row = JSON.parse(route.request().postData() || '{}');
        if (titles(row.data).length === 2 && !titles(boot.state.cloud).includes('First')) boot.writeElsewhere(() => row.data);
      }
      return route.abort();
    });
    await addEvent(page, event(2, 'First'));
    await expect.poll(() => titles(boot.state.cloud)).toEqual(['Concert', 'First']);
    await addEvent(page, event(3, 'Second'));
    await page.waitForTimeout(400);
    lose = false;
    await page.reload();
    await synced(page);
    await expect.poll(() => titles(boot.state.cloud)).toEqual(['Concert', 'First', 'Second']);
  });

  test('still survive a reload when localStorage has no room for the list', async ({ page }) => {
    await page.addInitScript(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (this === window.localStorage && k === 'flux_sync_unsynced_v1') throw new DOMException('full', 'QuotaExceededError');
        return real.call(this, k, v);
      };
    });
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const net = await cut(page);
    await addEvent(page, event(2, 'Offline trip'));
    await page.waitForTimeout(400);
    boot.writeElsewhere((row) => ({ ...row }));   // so the save sent as the page closes finds a newer row
    net.on = false;
    await page.reload();
    await synced(page);
    await expect.poll(() => titles(boot.state.cloud)).toEqual(['Concert', 'Offline trip']);
  });

  test('guard: with nowhere to keep the list, syncing goes on as normal', async ({ page }) => {
    await page.addInitScript(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'flux_sync_unsynced_v1' || k === 'flux_store_id') throw new DOMException('full', 'QuotaExceededError');
        return real.call(this, k, v);
      };
    });
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    await addEvent(page, event(2, 'Trip'));
    await expect.poll(() => titles(boot.state.cloud)).toEqual(['Concert', 'Trip']);
  });

  test('guard: another account on the same browser gets none of it', async ({ page }) => {
    await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const net = await cut(page);
    await addEvent(page, event(2, 'Private trip'));
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => localStorage.getItem('flux_sync_unsynced_v1'))).toContain('events');
    const other = await otherAccount(page, { createdDaysAgo: 200, row: { tasks: [task(9, 'Theirs')], events: [], onboarded: true, syncCas: 1 }, role: 'student' });
    net.on = false;
    await page.evaluate(([k, s]) => localStorage.setItem(k!, s!), [AUTH_KEY, other.session]);
    await page.reload();
    await synced(page);
    await page.waitForTimeout(3000);
    expect(titles(other.state.row)).toEqual([]);
    expect((other.state.row.tasks as any[]).map((t) => t.name)).toEqual(['Theirs']);
    expect(await localEvents(page)).toEqual([]);
  });
});

test.describe('S3 signing out with changes not saved yet', () => {
  test('online: saves them first and does not ask twice', async ({ page }) => {
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const said = answer(page, [true, true]);
    await page.evaluate((e) => {
      const x = window as any;
      x.save('flux_events', [...x.load('flux_events', []), e]);
      void x.signOut();
    }, event(2, 'Last second'));
    await expect(page.locator('#loginScreen')).toBeVisible({ timeout: 20_000 });
    expect(titles(boot.state.cloud)).toEqual(['Concert', 'Last second']);
    expect(said).toEqual(['Sign out?']);
  });

  for (const how of ['abort', 'hang'] as const) {
    test(`${how === 'abort' ? 'offline' : 'a server that never answers'}: says what would be lost, Cancel stays, OK still signs out`, async ({ page }) => {
      await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
      await open(page);
      await cut(page, how);
      await addEvent(page, event(2, 'Offline trip'));
      await page.evaluate(() => {
        const x = window as any;
        const list = x.getCloudPayload().tasks;
        list.push({ id: 3, name: 'Offline task', done: false, date: '2027-01-16' });
        x.save('tasks', list);
      });
      const said = answer(page, [true, false, true, true]);
      const t0 = Date.now();
      await page.evaluate(() => (window as any).signOut());
      expect(Date.now() - t0).toBeLessThan(9000);
      expect(said).toHaveLength(2);
      expect(said[1]).toContain('Offline task');
      expect(said[1]).toContain('Calendar events');
      expect(await page.evaluate(() => (window as any).FluxSync.status())).toMatchObject({ signedIn: true, pushIntervalActive: true });
      expect(await localEvents(page)).toEqual(['Concert', 'Offline trip']);
      await page.evaluate(() => { void (window as any).signOut(); });
      await expect(page.locator('#loginScreen')).toBeVisible({ timeout: 25_000 });
      expect(await page.evaluate((k) => localStorage.getItem(k), AUTH_KEY)).toBeNull();
    });
  }
});

/** A different account from bootSignedIn's, answered here: its planner row, role row and age are up to the test. */
async function otherAccount(page: Page, opts: { createdDaysAgo: number; row?: any; role?: string | null; roleError?: boolean; rowError?: boolean }) {
  const uid = '99999999-2222-4333-8444-555555555555';
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id: uid, aud: 'authenticated', role: 'authenticated', email: 'other@flux.test', app_metadata: { provider: 'email' },
    user_metadata: { full_name: 'Other Person' }, created_at: new Date(Date.now() - opts.createdDaysAgo * 864e5).toISOString(),
  };
  const session = JSON.stringify({
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, exp, role: 'authenticated', aud: 'authenticated' })}.sig`,
    refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user,
  });
  const state = { row: opts.row ?? null, at: 'a0', role: opts.role ?? null, n: 0 };
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    const req = route.request(); const url = req.url();
    if (!url.includes('.supabase.co')) return route.abort();
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/rest/v1/user_data')) {
      if (req.method() === 'GET') {
        if (!url.includes(uid)) return json(406, { code: 'PGRST116', message: 'no rows' });
        if (opts.rowError) return json(500, { code: 'XX000', message: 'down' });
        if (!state.row) return json(406, { code: 'PGRST116', message: 'no rows' });
        return json(200, { data: state.row, updated_at: state.at });
      }
      const p = JSON.parse(req.postData() || '{}'); const row = Array.isArray(p) ? p[0] : p;
      if (req.method() === 'PATCH' && !url.includes(uid)) return route.fallback();   // the first account's, as its page closes
      if (req.method() === 'POST' && state.row) return json(201, []);
      if (row?.data) { state.row = row.data; state.at = 'a' + ++state.n; }
      return json(200, [{ updated_at: state.at }]);
    }
    if (url.includes('/rest/v1/user_roles')) {
      if (req.method() === 'GET') {
        if (opts.roleError) return json(500, { code: 'XX000', message: 'down' });
        const row = state.role ? { user_id: uid, role: state.role, display_name: 'Other Person' } : null;
        return json(200, single ? row : row ? [row] : []);
      }
      const p = JSON.parse(req.postData() || '{}'); const row = Array.isArray(p) ? p[0] : p;
      if (row?.role) state.role = row.role;
      return json(201, []);
    }
    if (url.includes('/auth/v1/user')) return json(200, user);
    if (url.includes('/auth/v1/token')) return json(200, JSON.parse(session));
    return json(200, single ? null : []);
  });
  return { state, session, uid };
}
async function signInAsOther(page: Page, opts: Parameters<typeof otherAccount>[1]) {
  const other = await otherAccount(page, opts);
  await page.addInitScript(([k, s]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem(k, s);
    localStorage.setItem('flux_splash_shown', '"1"');
  }, [AUTH_KEY, other.session] as const);
  await page.goto('/');
  return other;
}

test.describe('S6 first-time setup', () => {
  test('a brand-new account sees it, and again after closing it half way, until done', async ({ page }) => {
    const other = await signInAsOther(page, { createdDaysAgo: 0 });
    await expect(page.locator('#onboarding')).toHaveClass(/visible/, { timeout: 30_000 });
    expect(other.state.role).toBe('student');
    await page.reload();
    await expect(page.locator('#onboarding')).toHaveClass(/visible/, { timeout: 30_000 });
    await page.evaluate(() => (window as any).save('flux_onboarded', true));
    await page.reload();
    await page.waitForFunction(() => (window as any).FluxSync?.status().lastSyncedAt > 0);
    await page.waitForTimeout(2500);
    await expect(page.locator('#onboarding')).not.toHaveClass(/visible/);
  });

  const existing: [string, Parameters<typeof otherAccount>[1]][] = [
    ['a student with a role row but no planner row', { createdDaysAgo: 2, role: 'student' }],
    ['a teacher with nothing in the planner', { createdDaysAgo: 400, role: 'teacher', row: { tasks: [], syncCas: 1 } }],
    ['a planner row but no role row', { createdDaysAgo: 2, row: { tasks: [], syncCas: 1 } }],
    ['an old account whose rows cannot be found', { createdDaysAgo: 400 }],
    ['an account whose role cannot be read', { createdDaysAgo: 2, roleError: true }],
    ['an account whose planner cannot be read', { createdDaysAgo: 2, rowError: true }],
  ];
  for (const [what, opts] of existing) {
    test(`guard: not ${what}`, async ({ page }) => {
      const other = await signInAsOther(page, opts);
      await page.waitForFunction(() => (window as any).FluxSync?.status().signedIn, undefined, { timeout: 30_000 });
      await page.waitForTimeout(4500);
      await expect(page.locator('#onboarding')).not.toHaveClass(/visible/);
      await expect(page.locator('#eduOnboardOverlay')).toHaveCount(0);
      if (opts.role) expect(other.state.role).toBe(opts.role);
      if (opts.roleError) expect(other.state.role).toBeNull();       // nothing written over a role it could not read
    });
  }
});

test.describe('S7 backup files', () => {
  test('an old file restores what is missing, keeps what is here, and says so', async ({ page }) => {
    await bootSignedIn(page, { tasks: CLOUD().tasks, cloud: CLOUD() });
    await open(page);
    const said = answer(page, [true]);
    const old = {
      tasks: [task(1, 'Old essay name'), task(50, 'Lost task')],
      notes: [{ id: 60, title: 'Lost note', body: 'text<img src=x onerror="window.__ran=1">' }],
      habits: [{ id: 8, name: 'Stretch' }], goals: [], colleges: [], moodHistory: [{ date: '2026-12-01', mood: 4 }],
      schoolInfo: { locker: '12' }, classes: [{ id: 70, name: 'Biology', period: 1 }],
      flux_events: [event(9, 'Old party')], flux_weekly_events: [], exportDate: '2026-10-01T00:00:00Z',
    };
    await page.setInputFiles('#importEncryptedFile', { name: 'flux-data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
    await expect(page.locator('#toastLive')).toContainText('Restored from backup: 1 task, 1 note');
    await expect(page.locator('#toastLive')).toContainText('1 calendar events');
    expect(said[0]).toContain('not changed or deleted');
    const now = await page.evaluate(() => (window as any).getCloudPayload());
    expect(now.tasks.map((t: any) => t.name)).toEqual(['Essay', 'Lab report', 'Lost task']);
    expect(now.habits.map((h: any) => h.name)).toEqual(['Read', 'Stretch']);
    expect(titles(now)).toEqual(['Concert', 'Old party']);
    expect(now.colleges).toHaveLength(1);
    expect(now.schoolInfo.locker).toBe('12');
    expect(now.notes[0].body).not.toContain('onerror');
    await page.setInputFiles('#importEncryptedFile', { name: 'flux-data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
    await expect(page.locator('#toastLive')).toContainText('Nothing to restore');
  });

  test('the download holds whole notes and no tokens, and brings back a deleted task', async ({ page }) => {
    const long = '<p>' + 'word '.repeat(60) + '<b>end</b></p>';
    const cloud = { ...CLOUD(), notes: [{ id: 60, title: 'Long note', body: long, updatedAt: 1000 }] };
    const boot = await bootSignedIn(page, { tasks: CLOUD().tasks, cloud, extraLocal: { flux_canvas_token: 'not-a-real-token', flux_canvas_host: 'canvas.test' } });
    await open(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => (window as any).exportData())]);
    const file = (await import('node:fs')).readFileSync(await dl.path());
    expect(String(file)).not.toContain('not-a-real-token');
    expect(JSON.parse(String(file)).notes[0].body).toBe(long);
    await page.evaluate(() => { const x = window as any; x.deleteTask ? x.deleteTask(2) : null; });
    await page.evaluate(() => {
      const x = window as any;
      const list = x.getCloudPayload().tasks; const i = list.findIndex((t: any) => t.id === 2);
      if (i >= 0) { list.splice(i, 1); x.save('tasks', list); x.syncKey('tasks'); }
    });
    await expect.poll(() => (boot.state.cloud.tasks || []).map((t) => t.id)).toEqual([1]);
    answer(page, [true]);
    await page.setInputFiles('#importEncryptedFile', { name: 'b.json', mimeType: 'application/json', buffer: file });
    await expect.poll(() => (boot.state.cloud.tasks || []).map((t) => t.id).sort()).toEqual([1, 2]);
    await page.reload();
    await synced(page);
    expect((boot.state.cloud.tasks || []).map((t) => t.id).sort()).toEqual([1, 2]);
  });
});

/** bootSignedIn as a teacher, with a stand-in meeting_notes table. */
async function bootTeacher(page: Page) {
  const notes: any[] = [{ id: 'n1', user_id: BOOT_UID, title: 'IEP review', meeting_date: '2026-12-01', body: 'Agreed on extra time.' }];
  const boot = await bootSignedIn(page, { tasks: [], cloud: { tasks: [], onboarded: true, syncCas: 1 } });
  await page.context().route(/\/rest\/v1\/(user_roles|meeting_notes)/, async (route) => {
    const req = route.request();
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.url().includes('user_roles')) {
      const row = { user_id: BOOT_UID, role: 'teacher', display_name: 'Boot Teacher' };
      return json(single ? row : [row]);
    }
    const id = (new URL(req.url()).searchParams.get('id') || '').replace('eq.', '');
    if (req.method() === 'PATCH') { Object.assign(notes.find((n) => n.id === id) || {}, JSON.parse(req.postData() || '{}')); return json([]); }
    if (req.method() === 'DELETE') { const i = notes.findIndex((n) => n.id === id); if (i >= 0) notes.splice(i, 1); return json([]); }
    return json(notes);
  });
  await open(page);
  return { boot, notes };
}

test.describe('Staff cards', () => {
  test('S8 a meeting note opens, saves changes and can be deleted', async ({ page }) => {
    const { notes } = await bootTeacher(page);
    await page.evaluate(() => { (window as any).nav('staffMeetingNotes'); return (window as any).FluxStaffPlatform.renderMeetingNotesPanel(); });
    const card = page.locator('[data-mn-id="n1"]');
    await card.click();
    await expect(page.locator('#mn_title')).toHaveValue('IEP review');
    await expect(page.locator('#mn_body')).toHaveValue('Agreed on extra time.');
    await page.locator('#mn_body').fill('Agreed on extra time and a quiet room.');
    await page.locator('#mn_save').click();
    await expect(page.locator('#mnModalRoot')).toHaveCount(0);
    expect(notes[0].body).toBe('Agreed on extra time and a quiet room.');

    const said = answer(page, [false, true, false, true]);
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#mn_body')).toHaveValue(/quiet room/);
    // Typed text is not lost to a stray Escape.
    await page.locator('#mn_title').fill('Changed');
    await page.keyboard.press('Escape');
    await expect(page.locator('#mnModalRoot')).toHaveCount(1);
    await page.waitForTimeout(50);
    await page.keyboard.press('Escape');
    await expect(page.locator('#mnModalRoot')).toHaveCount(0);
    expect(said[0]).toContain('without saving');
    await card.click();
    await page.locator('#mn_delete').click();
    expect(notes).toHaveLength(1);
    await page.locator('#mn_delete').click();
    await expect(page.locator('#mnModalRoot')).toHaveCount(0);
    expect(notes).toHaveLength(0);
  });

  test('S4 Profile and School info both save what is typed in them', async ({ page }) => {
    await bootTeacher(page);
    await page.evaluate(async () => {
      const x = window as any;
      x.renderSchool(); x.nav('profile'); x.renderProfile();
      await new Promise((r) => setTimeout(r, 800));
    });
    const profileRoom = page.locator('#profile input[placeholder="e.g. 204"]');
    await expect(profileRoom).toBeVisible();
    await profileRoom.fill('B-12');
    await page.locator('#profile').getByRole('button', { name: 'Save details' }).click();
    const info = () => page.evaluate((id) => (window as any).load('flux_teacher_school_' + id, {}).room, BOOT_UID);
    expect(await info()).toBe('B-12');
    await page.evaluate(() => { const x = window as any; x.nav('school'); x.renderSchool(); });
    await page.locator('#tsiRoom').fill('300');
    await page.locator('#tsiSaveBtn').click();
    expect(await info()).toBe('300');
    expect(await page.evaluate(() => document.querySelectorAll('#tsiRoom').length)).toBe(1);
  });

  test('S14 Escape closes the new message window', async ({ page }) => {
    await bootTeacher(page);
    await page.evaluate(async () => { (window as any).nav('staffMessages'); await new Promise((r) => setTimeout(r, 1200)); });
    await page.locator('.fsm-new-btn').first().click();
    await expect(page.locator('#fsmPickerModal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#fsmPickerModal')).toHaveCount(0);
  });
});

test.describe('Settings', () => {
  const luminance = (rgb: string) => { const [r, g, b] = (rgb.match(/[\d.]+/g) || []).map(Number); return (r * 299 + g * 587 + b * 114) / 1000; };

  test('S5 high contrast is dark on light and light on dark', async ({ page }) => {
    await gotoScenario(page, 'student-semester');
    const text = () => page.evaluate(() => {
      const card = document.querySelector('#dashboard .card, .card') as HTMLElement;
      const probe = document.createElement('div'); probe.textContent = 'x'; probe.style.cssText = 'color:var(--text)'; card.appendChild(probe);
      const out = getComputedStyle(probe).color; probe.remove(); return out;
    });
    await page.evaluate(() => { const x = window as any; x.applyTheme('light'); x.toggleHighContrast(); });
    expect(luminance(await text())).toBeLessThan(30);
    await page.evaluate(() => (window as any).applyTheme('dark'));
    expect(luminance(await text())).toBeGreaterThan(230);
    await page.evaluate(() => (window as any).applyTheme('light'));
    await page.reload();
    await expect(page.locator('#app')).toHaveClass(/visible/);
    await expect.poll(async () => luminance(await text())).toBeLessThan(30);
    await page.evaluate(() => (window as any).toggleHighContrast());
    const off = luminance(await text());
    expect(off).toBeLessThan(80);
  });

  test('S9 a custom text colour outlives a reload', async ({ page }) => {
    await gotoScenario(page, 'student-semester');
    await page.evaluate(() => (window as any).applyCustomVar('--text', '#ff8800'));
    await page.reload();
    await expect(page.locator('#app')).toHaveClass(/visible/);
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--text').trim())).toBe('#ff8800');
  });

  test('S11 text people wrote is neither translated nor sent', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => { if (/ai-proxy|functions\/v1/.test(r.url())) sent.push(r.url() + (r.postData() || '')); });
    await gotoScenario(page, 'student-semester');
    const out = await page.evaluate(async () => {
      const x = window as any;
      localStorage.setItem('flux_i18n_aicache_v1_es-US', JSON.stringify({ 'My secret plan': 'Mi plan secreto' }));
      x.save('flux_events', [{ id: 1, title: 'Close', date: '2027-01-01' }]);
      const el = document.createElement('div');
      el.innerHTML = '<span id="own">Close</span><span id="ui">Done</span><p class="fsm-msg-bubble" id="msg">Done</p><span id="free">My secret plan</span>';
      document.body.appendChild(el);
      x.FluxI18n.setLocale('es-US');
      await new Promise((r) => setTimeout(r, 2500));
      return ['own', 'ui', 'msg', 'free'].map((id) => document.getElementById(id)!.textContent);
    });
    expect(out).toEqual(['Close', 'Hecho', 'Done', 'My secret plan']);
    expect(sent.filter((s) => s.includes('secret') || s.includes('translator'))).toEqual([]);
  });

  test('S12 the / key goes nowhere while Flux AI is off', async ({ page }) => {
    await gotoScenario(page, 'student-semester');
    await page.evaluate(() => { (window as any).nav('calendar'); (document.activeElement as HTMLElement)?.blur(); });
    await page.waitForTimeout(800);
    await page.keyboard.press('/');
    await page.waitForTimeout(800);
    await expect(page.locator('#ai')).not.toHaveClass(/active/);
  });

  test('S13 an unreachable server is not called a wrong password', async ({ page }) => {
    await bootSignedIn(page, { tasks: [], cloud: { tasks: [], onboarded: true, syncCas: 1 } });
    await open(page);
    const net = await cut(page);
    const attempt = () => page.evaluate(async () => {
      const set = (id: string, v: string) => { (document.getElementById(id) as HTMLInputElement).value = v; };
      set('pwCurrent', 'Test-old-1'); set('pwNew', 'Test-new-22'); set('pwNew2', 'Test-new-22');
      await (window as any).fluxChangePassword();
      return document.getElementById('pwMsg')!.textContent;
    });
    expect(await attempt()).not.toContain('not right');
    net.on = false;
    await page.context().route(/auth\/v1\/token/, (r) => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) }));
    expect(await attempt()).toContain('not right');
  });
});
