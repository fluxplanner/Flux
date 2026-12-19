/* ============================================================================
   FLUX JREP VAULT  ·  flux-jrep-vault.mjs
   The JREP portal (jrep-portal.html, a Flux partner) reads and writes its
   classroom through this. Bundled by scripts/build-web-bundles.mjs into
   public/bundles/flux-jrep_vault.<hash>.js and loaded only by that page.

   Same pattern as flux-lumen-vault.mjs: the planner's Supabase project and
   default session key, so someone signed in to Flux is signed in here too.
   Signing in happens on the planner's own login (index.html), which sends
   them back (app.js, flux_return_to = "jrep-portal.html"). This file never
   starts a sign-in itself.

   Tables: supabase/migrations/20261216230000_jrep_classroom.sql and
   20261218190000_jrep_schedule.sql. Row-level
   security decides what each person sees; this file only asks.

     window.FluxJrepVault = {
       account() → { id, name } | null
       load()    → { me: { director, mentor, editor }, classes, members, posts,
                     comments, assignments, submissions, cycle, events }
       schedule() → { cycle, events } on its own, for a light re-check
       saveEvent({ id?, title, kind, date, start_time, end_time, class_id }) · removeEvent(id)
       setCycle({ name, start, final, move })
       join(code, name, grade) → class id
       post(classId, body) · comment(postId, classId, body) · removePost(id) · removeComment(id)
       assign({ class_id, title, details, due, points, week }) · removeAssignment(id)
       submit({ assignment_id, class_id, link, note }) · unsubmit(id)
       grade(submissionId, grade, feedback) · leave(classId, userId)
       signOut()
     }

   Errors carry .code: 'signed-out' | 'not-ready' (tables missing) |
   'offline' | 'denied' | 'invalid' | 'failed', and .message in plain words.
   ========================================================================== */
import { createClient } from '@supabase/supabase-js';

const SB_URL = 'https://lfigdijuqmbensebnevo.supabase.co';
const SB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmaWdkaWp1cW1iZW5zZWJuZXZvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMzNjEzMDgsImV4cCI6MjA4ODkzNzMwOH0.qG1d9DLKrs0qqLgAp-6UGdaU7xWvlg2sWq-oD-y2kVo';
const USER_DOMAIN = '@users.fluxplanner.app'; // app.js FLUX_USER_DOMAIN

/* Tests may provide their own vault first. */
if (!window.FluxJrepVault) {
  let sb = null;
  const client = () => sb || (sb = createClient(SB_URL, SB_ANON, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  }));

  const fail = (code, message, cause) => Object.assign(new Error(message || code), { code, cause });

  function wrap(error) {
    const msg = String((error && (error.message || error.details)) || '');
    const code = error && error.code;
    if (code === 'PGRST205' || code === '42P01' || code === 'PGRST202') return fail('not-ready', 'The JREP portal is not switched on yet.', error);
    if (/JWT/i.test(msg) || code === 'PGRST301') return fail('signed-out', 'Please sign in again.', error);
    if (code === '42501') return fail('denied', msg || 'You can’t do that in this class.', error);
    if (code === 'P0002' || code === '22023' || code === '23514' || code === '23505') return fail('invalid', msg, error);
    if (/fetch|network|Load failed/i.test(msg)) return fail('offline', 'You look offline. Try again when you’re connected.', error);
    return fail('failed', 'Something went wrong. Try again.', error);
  }

  async function run(q) {
    const { data, error } = await q;
    if (error) throw wrap(error);
    return data;
  }

  /* Username accounts have a made-up address; show the username. */
  function nameOf(user) {
    const meta = user.user_metadata || {};
    const email = String(user.email || '');
    return meta.full_name || meta.username || (email.endsWith(USER_DOMAIN) ? email.slice(0, -USER_DOMAIN.length) : email) || 'Student';
  }

  async function account() {
    try {
      const { data } = await client().auth.getSession();
      const s = data && data.session;
      return s && s.user ? { id: s.user.id, name: nameOf(s.user) } : null;
    } catch (e) {
      throw wrap(e);
    }
  }

  async function need() {
    const who = await account();
    if (!who) throw fail('signed-out', 'Please sign in.');
    return who;
  }

  // Times come back as HH:MM:SS; the page works in HH:MM.
  async function schedule() {
    const db = client();
    const [cycle, events] = await Promise.all([
      run(db.from('jrep_cycle').select('name, start_date, is_final').single()),
      run(db.from('jrep_events').select('id, title, kind, date, start_time, end_time, class_id').order('date').order('start_time', { nullsFirst: true }).order('id')),
    ]);
    const hm = (t) => (t ? t.slice(0, 5) : '');
    return { cycle, events: events.map((e) => ({ ...e, start_time: hm(e.start_time), end_time: hm(e.end_time) })) };
  }

  // Row-level security turns a refused update or delete into "no rows": say so.
  async function changed(q) {
    const rows = await run(q.select('id'));
    if (!rows.length) throw fail('denied', 'That event is gone, or you can’t change the schedule. Refresh and try again.');
    return rows[0];
  }

  async function load() {
    await need();
    const db = client();
    const [me, classes, members, posts, comments, assignments, submissions, plan] = await Promise.all([
      run(db.rpc('jrep_me')),
      run(db.from('jrep_classes').select('id, name, code').order('id')),
      run(db.from('jrep_members').select('class_id, user_id, role, name, grade, joined_at')),
      run(db.from('jrep_posts').select('id, class_id, author_id, body, created_at').order('created_at', { ascending: false }).limit(500)),
      run(db.from('jrep_comments').select('id, post_id, class_id, author_id, body, created_at').order('created_at').limit(2000)),
      run(db.from('jrep_assignments').select('id, class_id, title, details, due, points, week, created_at').order('due')),
      run(db.from('jrep_submissions').select('id, assignment_id, class_id, student_id, link, note, submitted_at, grade, feedback, graded_at')),
      schedule(),
    ]);
    return { me: me || { director: false, mentor: false, editor: false }, classes, members, posts, comments, assignments, submissions, ...plan };
  }

  const one = (q) => run(q.select().single());

  window.FluxJrepVault = {
    account,
    load,
    schedule,
    saveEvent: async (e) => {
      await need();
      const row = { title: e.title, kind: e.kind, date: e.date, start_time: e.start_time || null, end_time: e.end_time || null, class_id: e.class_id || null };
      const t = client().from('jrep_events');
      return e.id ? changed(t.update(row).eq('id', e.id)) : one(t.insert(row));
    },
    removeEvent: async (id) => { await need(); return changed(client().from('jrep_events').delete().eq('id', id)); },
    setCycle: async (c) => { await need(); return run(client().rpc('jrep_set_cycle', { p_name: c.name, p_start: c.start, p_final: !!c.final, p_move: !!c.move })); },
    join: async (code, name, grade) => { await need(); return run(client().rpc('jrep_join', { p_code: code, p_name: name, p_grade: grade || null })); },
    post: async (classId, body) => { await need(); return one(client().from('jrep_posts').insert({ class_id: classId, body })); },
    comment: async (postId, classId, body) => { await need(); return one(client().from('jrep_comments').insert({ post_id: postId, class_id: classId, body })); },
    removePost: async (id) => { await need(); return run(client().from('jrep_posts').delete().eq('id', id)); },
    removeComment: async (id) => { await need(); return run(client().from('jrep_comments').delete().eq('id', id)); },
    assign: async (a) => { await need(); return one(client().from('jrep_assignments').insert(a)); },
    removeAssignment: async (id) => { await need(); return run(client().from('jrep_assignments').delete().eq('id', id)); },
    submit: async (s) => { await need(); return one(client().from('jrep_submissions').insert(s)); },
    unsubmit: async (id) => { await need(); return run(client().from('jrep_submissions').delete().eq('id', id)); },
    grade: async (id, grade, feedback) => { await need(); return run(client().rpc('jrep_grade', { p_submission: id, p_grade: grade, p_feedback: feedback || '' })); },
    leave: async (classId, userId) => { await need(); return run(client().from('jrep_members').delete().eq('class_id', classId).eq('user_id', userId)); },
    signOut: async () => { const { error } = await client().auth.signOut({ scope: 'local' }); if (error) throw wrap(error); return true; },
  };
  window.dispatchEvent(new Event('flux-jrep-vault'));
}
