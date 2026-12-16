/* ============================================================================
   FLUX × JREP  ·  flux-jrep-link.js
   The JREP portal (jrep-portal.html, a Flux Partner) writes
   "flux_jrep_agenda" in this browser while its Flux Sync switch is on:
   workshops, the student's track check-ins, deadlines they still owe, and
   conference day. The planner draws those on its calendar the same way it
   draws Flux Tutor items (flux-tutor-link.js), with `_src: 'jrep'` so the day
   view labels them and links back to the portal.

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

  // The portal open in another tab: redraw the calendar when its agenda changes.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    try { if (typeof renderCalendar === 'function') renderCalendar(); } catch (err) { /* calendar not up yet */ }
  });

  window.FluxJrepLink = { itemsForDate: itemsForDate };
})();
