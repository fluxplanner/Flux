/* ============================================================================
   FLUX × JREP  ·  flux-jrep-link.js
   The JREP portal (jrep-portal.html, a Flux Partner) writes
   "flux_jrep_agenda" in this browser while its Flux Sync switch is on:
   workshops, the student's track check-ins, deadlines they still owe, and
   conference day. The planner draws those on its calendar the same way it
   draws Flux Tutor items (flux-tutor-link.js), with `_src: 'jrep'` so the day
   view labels them and links back to the portal.

   The JREP team edits that schedule, so the planner also re-reads the events
   itself (pull) and swaps them into the agenda; deadlines stay as written.

   Read only: nothing here is saved into the planner's own data, so cloud
   sync and Flux AI's context never see it.
   ========================================================================== */
(function () {
  'use strict';
  if (window.FluxJrepLink) return;

  var KEY = 'flux_jrep_agenda';
  var DAY = /^\d{4}-\d{2}-\d{2}$/;
  var TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  var HREF = /^jrep-portal\.html#[A-Za-z0-9_\-\/]{0,200}$/;

  function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
  function read() {
    try {
      var a = JSON.parse(localStorage.getItem(KEY) || 'null');
      return a && Array.isArray(a.items) ? a.items.slice(0, 160) : [];
    } catch (e) { return []; }
  }

  /** Calendar items for one day, shaped like the planner's linked items. */
  function itemsForDate(day) {
    if (!DAY.test(day)) return [];
    return read().filter(function (x) { return x && x.date === day; }).map(function (x, i) {
      return {
        id: 'fj_' + day + '_' + i,
        title: str(x.title, 140) || 'JREP',
        date: day,
        time: TIME.test(String(x.time || '')) ? x.time : '',
        scope: 'school',
        _synara: true,
        _src: 'jrep',
        _kind: x.kind === 'due' ? 'due' : 'event',
        _href: HREF.test(String(x.href || '')) ? x.href : 'jrep-portal.html#/schedule',
      };
    });
  }

  /** Swap the agenda's events for the JREP team's current ones. */
  var pulled = 0;
  async function pull() {
    if (document.visibilityState !== 'visible' || Date.now() - pulled < 300000) return;
    var before = localStorage.getItem(KEY), a = null;
    try { a = JSON.parse(before || 'null'); } catch (e) { /* damaged: the portal rewrites it */ }
    if (!a || !Array.isArray(a.items) || !a.tracks || typeof getSB !== 'function') return;
    var sb = getSB();
    if (!sb) return;
    var session = (await sb.auth.getSession()).data.session;
    if (!session) return;
    pulled = Date.now();
    var from = new Date(); from.setDate(from.getDate() - 14);
    var res = await sb.from('jrep_events').select('title, date, start_time, end_time, class_id').gte('date', from.toISOString().slice(0, 10)).order('date').limit(120);
    if (res.error || !Array.isArray(res.data)) return;
    // The portal wrote a newer one, or sync was switched off, while we asked.
    if (localStorage.getItem(KEY) !== before) return;
    var events = res.data.filter(function (e) { return !e.class_id || a.tracks === 'all' || a.tracks.indexOf(e.class_id) >= 0; }).map(function (e) {
      return { date: e.date, time: (e.start_time || '').slice(0, 5), end: (e.end_time || '').slice(0, 5), title: e.title, kind: 'event', href: 'jrep-portal.html#/' + (e.class_id && a.tracks !== 'all' ? 'class/' + e.class_id : 'schedule') };
    });
    a.items = a.items.filter(function (x) { return x && x.kind !== 'event'; }).concat(events)
      .sort(function (x, y) { return (x.date + (x.time || '')).localeCompare(y.date + (y.time || '')); });
    localStorage.setItem(KEY, JSON.stringify(a));
    if (typeof renderCalendar === 'function') renderCalendar();
  }
  function tryPull() { pull().catch(function (e) { console.warn('[Flux] JREP schedule not refreshed:', e && e.message); }); }
  setTimeout(tryPull, 4000); // after sign-in has settled
  setInterval(tryPull, 300000);
  document.addEventListener('visibilitychange', tryPull);

  // The portal open in another tab: redraw the calendar when its agenda changes.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    try { if (typeof renderCalendar === 'function') renderCalendar(); } catch (err) { /* calendar not up yet */ }
  });

  window.FluxJrepLink = { itemsForDate: itemsForDate, pull: pull };
})();
