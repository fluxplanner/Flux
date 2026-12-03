import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

/* CI runs Node 20, which cannot import a .ts file. Strip the types with
   esbuild and import the result, as ai-models.test.mjs does. */
const src = readFileSync(new URL('../../supabase/functions/_shared/reminders.ts', import.meta.url), 'utf8');
const { code } = transformSync(src, { loader: 'ts', format: 'esm' });
const R = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

/**
 * The daily reminder (phone, Telegram, Discord) and the calendar feed all
 * decide "what is due" here, from the planner blob in user_data.data.
 */

const blob = (tasks, settings = {}, sessionLog = []) => ({ tasks, settings, sessionLog });
const T = (name, date, done = false, id = name) => ({ id, name, date, done });

test('local date and time follow the time zone, not UTC', () => {
  // 03:30 UTC on Dec 4 is still the evening of Dec 3 in Detroit.
  const at = new Date('2026-12-04T03:30:00Z');
  assert.equal(R.localDate('America/Detroit', at), '2026-12-03');
  assert.equal(R.localHM('America/Detroit', at), '22:30');
  assert.equal(R.localDate('UTC', at), '2026-12-04');
});

test('nextDay crosses month and year ends', () => {
  assert.equal(R.nextDay('2026-12-31'), '2027-01-01');
  assert.equal(R.nextDay('2028-02-28'), '2028-02-29');
});

test('due soon means open work due today or tomorrow, soonest first', () => {
  const b = blob([
    T('Essay', '2026-12-04'),
    T('Quiz', '2026-12-03'),
    T('Done already', '2026-12-03', true),
    T('Next week', '2026-12-10'),
    T('Overdue', '2026-12-01'),
    { name: 'No date' },
    null,
  ]);
  assert.deepEqual(R.dueSoonFor(b, '2026-12-03', '15:00').map((t) => t.name), ['Quiz', 'Essay']);
});

test('no reminder when the student turned due-soon alerts off', () => {
  const b = blob([T('Quiz', '2026-12-03')], { notifyDueSoon: false });
  assert.deepEqual(R.dueSoonFor(b, '2026-12-03', '15:00'), []);
});

test('quiet hours hold the reminder, including windows that wrap midnight', () => {
  const tasks = [T('Quiz', '2026-12-03')];
  const school = blob(tasks, { quiet: true, dndStart: '08:00', dndEnd: '15:30' });
  assert.equal(R.dueSoonFor(school, '2026-12-03', '15:00').length, 0);
  assert.equal(R.dueSoonFor(school, '2026-12-03', '16:00').length, 1);
  const night = blob(tasks, { quiet: true, dndStart: '22:00', dndEnd: '07:00' });
  assert.equal(R.dueSoonFor(night, '2026-12-03', '23:00').length, 0);
  assert.equal(R.dueSoonFor(night, '2026-12-03', '17:00').length, 1);
  // quiet hours set but switched off: no hold
  const off = blob(tasks, { quiet: false, dndStart: '08:00', dndEnd: '23:00' });
  assert.equal(R.dueSoonFor(off, '2026-12-03', '15:00').length, 1);
});

test('chat message names each task and when it is due, capped', () => {
  const tasks = Array.from({ length: 12 }, (_, i) => T(`Task ${i}`, i % 2 ? '2026-12-04' : '2026-12-03'));
  const msg = R.formatTaskList(tasks, '2026-12-03', 'Due soon:', 10);
  assert.match(msg, /^Due soon:\n• Task 0 \(today\)\n• Task 1 \(tomorrow\)/);
  assert.match(msg, /…and 2 more in Flux\.$/);
  assert.equal(R.formatTaskList([], '2026-12-03', 'Due soon:'), '');
  assert.match(R.formatTaskList([T('Lab', '2026-12-08')], '2026-12-03', 'x'), /Lab \(Tue, Dec 8\)/);
});

test('push notification text', () => {
  assert.deepEqual(R.pushPayload([T('Quiz', '2026-12-03')], '2026-12-03'),
    { title: 'Due soon', body: 'Quiz — due today.', tag: 'flux-due-soon' });
  assert.equal(R.pushPayload([T('Quiz', '2026-12-03'), T('Essay', '2026-12-04')], '2026-12-03').body,
    'Quiz and 1 more by tomorrow.');
});

test('calendar feed: open dated tasks as all-day events with a day-before alert', () => {
  const ics = R.buildIcs(blob([
    T('Essay, part 1; draft', '2026-12-04', false, 1733.5),
    T('Done', '2026-12-05', true),
    { name: 'No date' },
    T('Bad date', 'soon'),
  ], {}, [{ date: '2026-12-01', mins: 25, subject: 'Bio' }, { date: '2026-12-02', mins: 0 }]), true);
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-1), 'END:VCALENDAR');
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 2);
  assert.ok(lines.includes('UID:flux-task-1733.5@fluxplanner'));
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20261204'));
  assert.ok(lines.includes('SUMMARY:Essay\\, part 1\\; draft'));
  assert.ok(lines.includes('TRIGGER:-P1D'));
  assert.ok(lines.includes('SUMMARY:Focus: 25 min (Bio)'));
  assert.ok(!ics.includes('Done'));
  assert.equal(R.buildIcs(blob([], {}, [{ date: '2026-12-01', mins: 25 }]), false).includes('Focus'), false);
});

test('link codes: 8 characters with no look-alikes', () => {
  assert.ok(R.isLinkCode('K7QM2XPA'));
  assert.ok(!R.isLinkCode('K7QM2XP'));
  assert.ok(!R.isLinkCode('K7QM2XP0')); // zero
  assert.ok(!R.isLinkCode('K7QM2XPI')); // I
  assert.ok(!R.isLinkCode('k7qm2xpa'));
});

/* ── Canvas in the reminder ── */

// Shaped like GET /api/v1/planner/items.
const P = (type, id, title, due, extra = {}) => ({
  plannable_type: type,
  plannable_id: id,
  plannable_date: due,
  plannable: { title, due_at: due, ...(extra.assignment_id ? { assignment_id: extra.assignment_id } : {}) },
  submissions: extra.submissions ?? { submitted: false, excused: false },
  planner_override: extra.override ?? null,
  context_name: extra.course ?? 'Biology',
});

test('Canvas: work the planner never imported is added, in local days', () => {
  const b = blob([T('Essay', '2026-12-03')]);
  const items = R.canvasItemsFrom([
    // 23:59 Detroit on Dec 4 is 04:59 UTC on Dec 5: still "tomorrow".
    P('assignment', 11, 'Lab report', '2026-12-05T04:59:00Z'),
    P('assignment', 12, 'Next week', '2026-12-10T04:59:00Z'),
    P('planner_note', 13, 'My own note', '2026-12-03T20:00:00Z'),
    P('wiki_page', 14, 'Reading', '2026-12-03T20:00:00Z'),
  ]);
  const out = R.withCanvas(R.dueSoonFor(b, '2026-12-03', '15:05'), b, items, '2026-12-03', 'America/Detroit');
  assert.deepEqual(out.map((t) => [t.name, t.date]), [['Essay', '2026-12-03'], ['Lab report', '2026-12-04']]);
  assert.equal(out[1].subject, 'Biology');
});

test('Canvas: work already in the planner is not listed twice, even when ticked off there', () => {
  const b = blob([
    { id: 1, name: 'Lab (my name)', date: '2026-12-04', canvasAssignmentId: 11 },
    { id: 2, name: 'Quiz done', date: '2026-12-04', done: true, canvasQuizId: 21 },
    { id: 3, name: 'Forum', date: '2026-12-04', done: true, canvasAssignmentId: 31 },
  ]);
  const items = R.canvasItemsFrom([
    P('assignment', 11, 'Lab report', '2026-12-04T20:00:00Z'),
    P('quiz', 21, 'Quiz 3', '2026-12-04T20:00:00Z', { assignment_id: 22 }),
    // A graded discussion: its assignment id is the one Flux imported.
    P('discussion_topic', 30, 'Forum post', '2026-12-04T20:00:00Z', { assignment_id: 31 }),
  ]);
  const out = R.withCanvas(R.dueSoonFor(b, '2026-12-03', '15:05'), b, items, '2026-12-03', 'America/Detroit');
  assert.deepEqual(out.map((t) => t.name), ['Lab (my name)']);
});

test('Canvas: work handed in on Canvas drops out, planner copy included', () => {
  const b = blob([
    { id: 1, name: 'Lab', date: '2026-12-04', canvasAssignmentId: 11 },
    T('Flux-only task', '2026-12-04'),
  ]);
  const items = R.canvasItemsFrom([
    P('assignment', 11, 'Lab', '2026-12-04T20:00:00Z', { submissions: { submitted: true } }),
    P('assignment', 12, 'Excused', '2026-12-04T20:00:00Z', { submissions: { excused: true } }),
    P('assignment', 13, 'Ticked in Canvas', '2026-12-04T20:00:00Z', { override: { marked_complete: true } }),
    P('assignment', 15, 'Marked on paper', '2026-12-04T20:00:00Z', { submissions: { graded: true } }),
    P('assignment', 16, 'Still to do', '2026-12-04T20:00:00Z'),
  ]);
  const out = R.withCanvas(R.dueSoonFor(b, '2026-12-03', '15:05'), b, items, '2026-12-03', 'America/Detroit');
  assert.deepEqual(out.map((t) => t.name), ['Flux-only task', 'Still to do']);
});

test('Canvas: bad answers are ignored, and quiet hours still win', () => {
  assert.deepEqual(R.canvasItemsFrom({ errors: [{ message: 'Invalid access token.' }] }), []);
  assert.deepEqual(R.canvasItemsFrom([null, P('assignment', 1, 'No date', null)]), []);
  // An ungraded discussion: plannable_date is when it was posted, not a due date.
  const posted = { ...P('discussion_topic', 2, 'Chat thread', null, { submissions: false }), plannable_date: '2026-12-03T20:00:00Z' };
  assert.deepEqual(R.canvasItemsFrom([posted]), []);
  const quiet = blob([], { quiet: true, dndStart: '15:00', dndEnd: '16:00' });
  assert.equal(R.remindersAllowed(quiet, '15:30'), false);
  assert.equal(R.remindersAllowed(quiet, '16:30'), true);
  assert.equal(R.remindersAllowed(blob([], { notifyDueSoon: false }), '16:30'), false);
});
