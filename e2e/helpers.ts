import { expect, type Page } from '@playwright/test';

/** Phase 12–36 mega-release flags for flag-on E2E smoke. Set E2E_MEGA_FLAGS=1 to enable. */
export const MEGA_RELEASE_FLAGS: Record<string, boolean> = {
  enable_deep_links: true,
  enable_sync_queue_ui: true,
  enable_voice_task_capture: true,
  enable_gcal_busy_overlay: true,
  enable_recurring_exceptions: true,
  enable_subject_theme_packs: true,
  enable_cmd_palette_v2: true,
  enable_global_search_v2: true,
  enable_smart_lists: true,
  enable_bulk_filter: true,
  enable_focus_intent: true,
  enable_habit_heatmap: true,
  enable_pomodoro_subject_presets: true,
  enable_meeting_mode: true,
  enable_mood_velocity: true,
  enable_screenshot_snip: true,
  enable_event_buffer: true,
  enable_travel_time: true,
  enable_ambient_weather: true,
  enable_energy_scheduling: true,
  enable_rest_day_plan: true,
  enable_geofence_reminders: true,
  enable_exam_prep_plan: true,
  enable_syllabus_week_scaffold: true,
  enable_task_template_marketplace: true,
  enable_focus_score: true,
  enable_email_task_inbox: true,
  enable_automation_hooks: true,
  enable_ical_subscribe: true,
  enable_ics_timetable_import: true,
  enable_sport_practice_pack: true,
  enable_cs_snippet_library: true,
  enable_unit_converter_favorites: true,
  enable_periodic_srs_quiz: true,
  enable_flashcard_generator: true,
  enable_srs_deck_mode: true,
  enable_latex_live_preview: true,
  enable_equation_ocr_latex: true,
  enable_wiki_backlinks: true,
  enable_notion_obsidian_export: true,
  enable_mind_map_tasks: true,
  enable_handwriting_to_text: true,
  enable_citation_helper: true,
  enable_calc_history: true,
};

export async function gotoScenario(page: Page, scenario: string) {
  if (process.env.E2E_MEGA_FLAGS === '1') {
    await page.addInitScript((flags) => {
      window.FLUX_EXPERIMENTS = { ...(window.FLUX_EXPERIMENTS || {}), ...flags };
    }, MEGA_RELEASE_FLAGS);
  }
  await page.goto(`/?e2e=1&scenario=${encodeURIComponent(scenario)}`);
  await expect(page.locator('#app')).toHaveClass(/visible/);
}

export async function openSidebarTab(page: Page, tab: string) {
  const item = page.locator(`#sidebar .nav-item[data-tab="${tab}"]`).first();
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.locator(`#${tab}.panel.active`)).toBeVisible({ timeout: 15_000 });
}

/**
 * Bring a Study Tools tab into the strip, selecting its unit if it has one.
 *
 * Study Tools nests umbrella → subject → unit → tool. A subject with a unit row
 * renders only the selected unit's tools, so a tab a spec asks for by id may be
 * legitimately absent from the DOM until the right chip is clicked — which is
 * exactly what a student does.
 *
 * Deliberately a search rather than a lookup table: it clicks through the chips
 * until the tool shows up, so it keeps working when a tool is re-filed into a
 * different unit. Subjects with no unit row return on the first check, so this
 * is a no-op for Chemistry, the languages, History and the rest.
 *
 * Call it after selectSubject() and before locating the tab.
 */
/**
 * The unit ids in the current subject's row, read once up front.
 *
 * Chips must be addressed by `data-unit`, never by an nth() index. Clicking one
 * rebuilds the entire stage — `stage.innerHTML = …` in renderRegistered — so
 * every chip element is destroyed and replaced on each click. An index-based
 * locator re-resolves against that fresh row and can act on a chip other than
 * the one it measured, silently skipping a unit and leaving the tool unfound.
 * That produced a ~1-in-3 `no "ab-apps" tab under math` failure, always on a
 * unit at index 1 or later, never on the one that renders first.
 */
async function unitIdsOf(page: Page): Promise<string[]> {
  /* Both the unit row and the tab strip carry data-sid, and during a subject
     switch they disagree for a frame. Reading then hands back the *previous*
     subject's unit ids, so every click that follows addresses a row that is no
     longer on screen, the search finds nothing, and the caller reports the tool
     as missing. Waiting for the two to agree is what makes the read meaningful.
     This was the residual ~1-in-4 `no "orc-transpose" tab under music`. */
  await page.waitForFunction(() => {
    const strip = document.querySelector('#fshChemTabs[data-sid]') as HTMLElement | null;
    if (!strip) return false;
    /* selectSubject lights the pill at once but builds the panel a frame
       later, so straight after the call the strip and row still agree — on the
       *old* subject. Under load that frame arrives late enough for the walk
       below to click the previous subject's first chip, watch it be swapped
       out from under the click, and burn the whole 60s budget retrying. */
    const pill = document.querySelector('#fshRail .fsh-pill.active') as HTMLElement | null;
    if (pill && pill.dataset.sub && pill.dataset.sub !== strip.dataset.sid) return false;
    const row = document.querySelector('.fsh-units[data-sid]') as HTMLElement | null;
    return !row || row.dataset.sid === strip.dataset.sid;
  }, undefined, { timeout: 10_000 });
  return page.evaluate(() =>
    [...document.querySelectorAll('.fsh-units .fsh-unit[data-unit]')]
      .map((c) => (c as HTMLElement).dataset.unit || '')
      .filter(Boolean));
}

export async function revealStudyTool(page: Page, tool: string): Promise<void> {
  const sel = `#fshChemTabs [data-tool="${tool}"]`;
  if (await page.locator(sel).count() > 0) return;
  for (const id of await unitIdsOf(page)) {
    const chip = page.locator(`.fsh-units .fsh-unit[data-unit="${id}"]`);
    await chip.click();
    /* The chip is addressed by data-unit, so this class can only be reporting
       on the chip just clicked — which is what made the earlier nth() version
       unsafe, not the signal itself. It is set in the same synchronous render
       that rebuilds the strip, so the new tabs are in the DOM the moment it
       passes.

       Waiting on the tool tab instead would be waiting on the real goal, but
       it costs a full timeout on every unit that does *not* hold it, which is
       most of them. At ~2s a miss that pushed this spec past the 60s budget
       and turned a passing walk into a timeout. */
    await expect(chip).toHaveClass(/\bactive\b/, { timeout: 5000 });
    if (await page.locator(sel).count() > 0) return;
  }
  // Fall through silently: the caller's own expect() gives a better failure
  // message naming the tool and subject than anything this could throw.
}

/**
 * Same as revealStudyTool, for specs that find a tab by its visible label
 * rather than its id.
 */
export async function revealStudyToolByText(page: Page, label: string): Promise<void> {
  const tab = () => page.locator('#fshChemTabs .fsh-chem-tab', { hasText: label });
  if (await tab().count() > 0) return;
  for (const id of await unitIdsOf(page)) {
    const chip = page.locator(`.fsh-units .fsh-unit[data-unit="${id}"]`);
    await chip.click();
    // Same reasoning as revealStudyTool: address the chip by data-unit, then
    // use the active class as the (fast) signal that the strip was rebuilt.
    await expect(chip).toHaveClass(/\bactive\b/, { timeout: 5000 });
    if (await tab().count() > 0) return;
  }
}

/**
 * Every tool id registered under the current subject, across all its units.
 *
 * Specs use this to prove *registration* — a module with a mistyped subject id
 * or missing from the bundle manifest throws nothing and renders nothing, so
 * "is this id present" is the only signal that it loaded. The unit row means
 * only one unit's tabs are in the DOM at a time, so reading the strip once now
 * answers a different and much weaker question than these specs are asking.
 *
 * Walks the chips and unions the results. Falls back to a single read for
 * subjects with no unit row.
 */
export async function allStudyTools(page: Page): Promise<{ id: string; label: string }[]> {
  const readStrip = () => page.evaluate(() =>
    [...document.querySelectorAll('#fshChemTabs .fsh-chem-tab')].map((t) => ({
      id: (t as HTMLElement).dataset.tool || '',
      label: (t.textContent || '').trim(),
    })));

  const unitIds = await unitIdsOf(page);
  if (unitIds.length === 0) return readStrip();

  const byId = new Map<string, { id: string; label: string }>();
  for (const id of unitIds) {
    const chip = page.locator(`.fsh-unit[data-unit="${id}"]`);
    await chip.click();
    /* Here the active class IS the right signal, unlike in revealStudyTool:
       this function has no particular tab to wait for, and the chip is
       addressed by data-unit, so the class can only be reporting on the chip
       that was just clicked. */
    await expect(chip).toHaveClass(/\bactive\b/, { timeout: 5000 });
    for (const t of await readStrip()) if (t.id) byId.set(t.id, t);
  }
  return [...byId.values()];
}

/** Just the ids — the common case. */
export async function allStudyToolIds(page: Page): Promise<string[]> {
  return (await allStudyTools(page)).map((t) => t.id);
}

// ── CSP / console-error guard (zero tolerance) ────────────────────────────────
// Attaches listeners for `securitypolicyviolation` events and console errors,
// then lets a spec assert that none fired. Call watchForViolations(page) BEFORE
// the first navigation, and assertNoCspOrConsoleViolations(page) at the end of
// the test. The log is keyed by page (WeakMap), so it is safe under fullyParallel.

type ViolationLog = { csp: string[]; consoleErrors: string[] };
const _violationLogs = new WeakMap<Page, ViolationLog>();

/**
 * Begin recording CSP violations and console errors for `page`. Must be awaited
 * before the first navigation so the init script + binding install in time.
 */
export async function watchForViolations(page: Page): Promise<void> {
  const log: ViolationLog = { csp: [], consoleErrors: [] };
  _violationLogs.set(page, log);

  // Exclusion-free: every console error counts, including browser network
  // resource-load 404s. The one known source of such noise (the not-yet-deployed
  // get_benchmarks RPC) is now gated off in flux-benchmarks.js, so the guard can
  // be strict — any 404 that appears is a real regression.
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    log.consoleErrors.push(`pageerror: ${err.message}`);
  });

  // CSP violations fire the in-page `securitypolicyviolation` event; forward
  // each to Node via a binding installed on every document before scripts run.
  await page.exposeFunction('__fluxReportCsp', (detail: string) => {
    log.csp.push(detail);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const ev = e as SecurityPolicyViolationEvent;
      const where = ev.blockedURI || ev.sourceFile || '(inline)';
      try {
        (window as unknown as { __fluxReportCsp?: (d: string) => void })
          .__fluxReportCsp?.(`${ev.violatedDirective} blocked ${where}`);
      } catch (_) { /* binding not ready yet — ignore */ }
    });
  });
}

/** Assert zero CSP violations and zero console errors were recorded for `page`. */
export function assertNoCspOrConsoleViolations(page: Page): void {
  const log = _violationLogs.get(page) ?? { csp: [], consoleErrors: [] };
  expect(log.csp, `CSP violations detected:\n${log.csp.join('\n')}`).toEqual([]);
  expect(
    log.consoleErrors,
    `console errors detected:\n${log.consoleErrors.join('\n')}`,
  ).toEqual([]);
}

// ── Signed-in boot against a stand-in Supabase ───────────────────────────────
// The real sign-in path (initAuth → handleSignedIn → syncFromCloud), with a
// session already on the device and every Supabase call answered here. Nothing
// leaves the machine. `holdFirstPull` keeps the first user_data read waiting
// until the test calls releasePull(), so a race can be set up on purpose.
// Writes are answered the way PostgREST answers fluxWriteRow's: an update
// lands only where the row's updated_at is still the one it names, an insert
// that ignores duplicates lands only where there is no row, and either
// returns the rows written. writeElsewhere() stands for another device or the
// Claude connector writing the row (a new updated_at).

export const BOOT_UID = '11111111-2222-4333-8444-555555555555';

export type BootTask = { id: number; name: string; done?: boolean; [k: string]: unknown };
export type CloudRow = { tasks?: BootTask[]; [k: string]: unknown };

export async function bootSignedIn(page: Page, opts: {
  tasks: BootTask[];
  cloud?: CloudRow;
  holdFirstPull?: boolean;
  /** This many reads of the row fail (a 500) before one succeeds. */
  failPulls?: number;
  /** This many reads of the row answer "no row" (PGRST116) although it is there. */
  missingPulls?: number;
  extraLocal?: Record<string, unknown>;
}) {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id: BOOT_UID, aud: 'authenticated', role: 'authenticated', email: 'boot@flux.test',
    user_metadata: { full_name: 'Boot Tester' }, app_metadata: { provider: 'email' }, created_at: '2026-01-01T00:00:00Z',
  };
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: BOOT_UID, exp, role: 'authenticated', aud: 'authenticated' })}.sig`,
    refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user,
  };
  const state = {
    cloud: JSON.parse(JSON.stringify(opts.cloud || { tasks: opts.tasks, onboarded: true })) as CloudRow,
    updatedAt: '2026-01-01T00:00:00+00:00' as string | null,
    pulls: 0,
    /** Writes sent, landed or not. */
    pushes: 0,
    /** Writes that matched no row: someone else had written first. */
    missed: 0,
    pushedBeforeFirstPull: false,
    firstPullServed: false,
    failedPulls: 0,
    missingPulls: 0,
  };
  let stamp = 0;
  const nextAt = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++stamp)).toISOString().replace('Z', '+00:00');
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  if (!opts.holdFirstPull) release();

  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    const req = route.request();
    const url = req.url();
    if (!url.includes('.supabase.co')) return route.abort();
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/rest/v1/user_data')) {
      if (req.method() === 'GET') {
        // The release gate reads the owner's row; that is not ours.
        if (!url.includes(BOOT_UID)) return json(406, { code: 'PGRST116', message: 'no rows' });
        state.pulls++;
        if (state.failedPulls < (opts.failPulls || 0)) {
          state.failedPulls++;
          return json(500, { code: 'XX000', message: 'upstream unavailable' });
        }
        if (state.missingPulls < (opts.missingPulls || 0)) {
          state.missingPulls++;
          return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
        }
        const first = state.pulls === 1;
        const snapshot = JSON.parse(JSON.stringify(state.cloud));
        const at = state.updatedAt;
        if (first) await gate;
        state.firstPullServed = true;
        return json(200, single ? { data: snapshot, updated_at: at } : [{ data: snapshot, updated_at: at }]);
      }
      state.pushes++;
      if (!state.firstPullServed) state.pushedBeforeFirstPull = true;
      const q = new URL(url).searchParams;
      const prefer = req.headers()['prefer'] || '';
      if (req.method() === 'PATCH') {
        const want = q.get('updated_at');
        if (want !== null && want !== (state.updatedAt === null ? 'is.null' : `eq.${state.updatedAt}`)) {
          state.missed++;
          return json(200, single ? null : []);
        }
      } else if (/resolution=ignore-duplicates/.test(prefer)) {
        state.missed++;                                // the row is there: an insert writes nothing
        return json(201, single ? null : []);
      }
      try {
        const p = JSON.parse(req.postData() || '{}');
        const row = Array.isArray(p) ? p[0] : p;
        if (row && row.data) state.cloud = row.data;
      } catch (_) { /* not a row */ }
      state.updatedAt = nextAt();
      const out = { updated_at: state.updatedAt };
      return json(req.method() === 'PATCH' ? 200 : 201, single ? out : [out]);
    }
    if (url.includes('/rest/v1/user_roles')) {
      const row = { user_id: BOOT_UID, role: 'student', display_name: 'Boot Tester' };
      return json(200, single ? row : [row]);
    }
    // Already has a confirmed recovery email: without one, the "add your email"
    // pop-up opens a few seconds in and covers whatever a test is pressing.
    if (url.includes('/functions/v1/account-recovery')) return json(200, { ok: true, email: 'boot@example.com', verified: true, canSend: true });
    if (url.includes('/auth/v1/user')) return json(200, user);
    if (url.includes('/auth/v1/token')) return json(200, session);
    return json(200, single ? null : []);
  });

  await page.addInitScript(([s, uid, tasks, extra]) => {
    // Once per tab: a reload must find what the app left, not a fresh seed.
    const n = Number(sessionStorage.getItem('__fluxBootLoads') || '0') + 1;
    sessionStorage.setItem('__fluxBootLoads', String(n));
    if (n > 1) return;
    localStorage.setItem('sb-lfigdijuqmbensebnevo-auth-token', JSON.stringify(s));
    const put = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
    put('flux_last_user_id', uid);
    put('flux_last_user_email', 'boot@flux.test');
    put('flux_splash_shown', '1');
    put('flux_onboarded', true);
    put('flux_onboarding_done_' + uid, true);
    put('flux_tour_completed', true);
    put('flux_tour_done', true);
    put('tasks', tasks);
    Object.entries(extra || {}).forEach(([k, v]) => put(k, v));
  }, [session, BOOT_UID, opts.tasks, opts.extraLocal || {}] as const);

  return {
    state,
    releasePull: () => release(),
    cloudTask: (id: number) => (state.cloud.tasks || []).find((t) => t.id === id),
    /** Another device, or the Claude connector, writes the row. */
    writeElsewhere: (change: (row: CloudRow) => CloudRow) => {
      state.cloud = change(JSON.parse(JSON.stringify(state.cloud)));
      state.updatedAt = nextAt();
    },
  };
}

/**
 * In the page, for tests that drive syncFromCloud / syncToCloud directly:
 * window.__fluxStubRow(row?) replaces the Supabase client with a stand-in for
 * the user_data row (window.__row, its updated_at window.__rowAt) that answers
 * like PostgREST does fluxWriteRow: an update lands only where updated_at still
 * matches, an insert only where there is no row. window.__writeRow(fn) is
 * another device (or Claude) writing it. window.__rowRead, if set, is awaited
 * by each read once it has taken its snapshot, to hold a pull in flight.
 */
export async function stubCloudRow(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    let n = 0;
    const land = (data: unknown) => {
      w.__row = JSON.parse(JSON.stringify(data));
      w.__rowAt = 'v' + ++n;
      return { data: [{ updated_at: w.__rowAt }], error: null };
    };
    w.__writeRow = (fn: (row: any) => any) => { land(fn(JSON.parse(JSON.stringify(w.__row)))); };
    w.__fluxStubRow = (init?: unknown) => {
      w.__row = JSON.parse(JSON.stringify(init ?? w.getCloudPayload()));
      w.__rowAt = 'v0';
      w.getSB = () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              single: async () => {
                const snap = { data: JSON.parse(JSON.stringify(w.__row)), updated_at: w.__rowAt };
                if (w.__rowRead) await w.__rowRead();
                return { data: snap, error: null };
              },
            }),
          }),
          update: (o: any) => {
            let want: unknown;
            const q: any = {
              eq: (k: string, v: unknown) => { if (k === 'updated_at') want = v; return q; },
              is: (k: string, v: unknown) => { if (k === 'updated_at') want = v; return q; },
              select: async () => (want === w.__rowAt ? land(o.data) : { data: [], error: null }),
            };
            return q;
          },
          upsert: (o: any) => ({ select: async () => (w.__row ? { data: [], error: null } : land(o.data)) }),
        }),
      });
    };
  });
}

/**
 * Study Tools opens on the student's own subjects when their classes match.
 * Specs about the subject areas want the full layout: open it.
 */
export async function showAllSubjects(page: Page): Promise<void> {
  const toggle = page.locator('#fshMineToggle');
  await toggle.waitFor({ state: 'attached' });
  if (await page.locator('#fshGroups').isHidden()) await toggle.click();
  await expect(page.locator('#fshGroups')).toBeVisible();
}
