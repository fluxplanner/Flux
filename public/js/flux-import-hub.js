/**
 * flux-import-hub.js — one place to import everything.
 *
 * Importing was scattered across School Info (schedule photo, .ics timetable),
 * the Google hub (Calendar / Classroom / Drive), Canvas, and Settings (backup).
 * This gathers the role-appropriate import methods into a single modal so users
 * don't have to hunt — and reassures them imports persist (they sync to the
 * account, so it's a one-time action). Each card routes to the EXISTING, proven
 * flow (no reimplementation). Exposed as window.openImportHub(). Self-contained.
 */
(function () {
  'use strict';

  var MODAL_ID = 'fluxImportHubModal';

  function isEducator() {
    try { return !!(window.FluxRole && window.FluxRole.isEducator && window.FluxRole.isEducator()); } catch (e) { return false; }
  }
  function toast(msg, kind) { try { if (typeof window.showToast === 'function') window.showToast(msg, kind || 'info'); } catch (e) {} }
  function close() { var m = document.getElementById(MODAL_ID); if (m) m.remove(); }

  /** Click an existing (possibly hidden) file input by id; the app's onchange
   *  handler does the parsing + persistence. Returns false if not present. */
  function clickInput(id) {
    var el = document.getElementById(id);
    if (!el) return false;
    el.click();
    return true;
  }
  function go(panel) { try { if (typeof window.nav === 'function') window.nav(panel); } catch (e) {} }

  /** Build the list of import cards available to the current user. */
  function cards() {
    var list = [];
    // Universal
    list.push({
      icon: '📅', title: 'Google Calendar',
      desc: 'Pull your Google Calendar events into Flux.',
      run: function () {
        close();
        if (typeof window.syncGoogleCalendar === 'function') { window.syncGoogleCalendar(); toast('Syncing Google Calendar…', 'info'); }
        else { go('calendar'); toast('Open Calendar to connect Google.', 'info'); }
      },
    });

    list.push({
      icon: '📋', title: 'Paste a list',
      desc: 'Paste an assignment sheet or syllabus — each line becomes a task. Works offline.',
      run: function () {
        close();
        if (window.FluxPasteImport) window.FluxPasteImport.open();
        else toast('Paste import is still loading. Try again in a moment.', 'info');
      },
    });

    if (!isEducator()) {
      // Only when the photo reader is on the page: it is off while Flux AI is paused.
      if (document.getElementById('schoolScheduleFile')) list.push({
        icon: '📷', title: 'Class schedule (photo or PDF)',
        desc: 'Upload a picture or PDF of your timetable — Flux reads it into classes.',
        run: function () { close(); if (!clickInput('schoolScheduleFile')) { go('school'); toast('Open School Info to import your schedule.', 'info'); } },
      });
      list.push({
        icon: '🗓️', title: 'Timetable file (.ics)',
        desc: 'Import a school .ics timetable into your weekly schedule.',
        run: function () {
          close();
          if (clickInput('fluxIcsFile')) return;
          go('school');
          setTimeout(function () { if (!clickInput('fluxIcsFile')) toast('Open School Info → Timetable to import your .ics file.', 'info'); }, 400);
        },
      });
      list.push({
        icon: '🏫', title: 'Schoology',
        desc: 'Paste your calendar link once, and assignments keep coming in.',
        run: function () {
          close();
          if (window.FluxSchoology) window.FluxSchoology.open();
          else go('canvas');
        },
      });
      list.push({
        icon: '🎓', title: 'Canvas',
        desc: 'Pull assignments and classes from Canvas in one go.',
        run: function () {
          close();
          if (typeof window.importEverythingFromCanvas === 'function') { window.importEverythingFromCanvas(); }
          else { go('canvas'); toast('Open the Canvas panel to import.', 'info'); }
        },
      });
    } else {
      list.push({
        icon: '🏫', title: 'Google Classroom',
        desc: 'Sync your Classroom courses and rosters.',
        run: function () { close(); go('canvas'); toast('Connect Google Classroom in the Google hub.', 'info'); },
      });
      list.push({
        icon: '📂', title: 'Google Drive',
        desc: 'Import documents and materials from Drive.',
        run: function () { close(); go('canvas'); toast('Import from Drive in the Google hub.', 'info'); },
      });
    }

    // Universal — restore
    list.push({
      icon: '♻️', title: 'Restore from backup',
      desc: 'Bring everything back from a Flux backup file.',
      run: function () { close(); if (!clickInput('importEncryptedFile')) { go('settings'); toast('Open Settings → Your data & info to restore a backup.', 'info'); } },
    });

    return list;
  }

  function open() {
    close();
    var defs = cards();
    var ov = document.createElement('div');
    ov.id = MODAL_ID;
    ov.className = 'modal-overlay';
    ov.style.display = 'flex';
    var items = defs.map(function (c, i) {
      return '<button type="button" class="fih-card" data-i="' + i + '">' +
        '<span class="fih-card-ico">' + c.icon + '</span>' +
        '<span class="fih-card-text"><span class="fih-card-title">' + c.title + '</span>' +
        '<span class="fih-card-desc">' + c.desc + '</span></span>' +
        '<span class="fih-card-arrow">→</span></button>';
    }).join('');
    ov.innerHTML =
      '<div class="modal fih-modal">' +
        '<div class="fih-head"><h3 class="fih-title">Import into Flux</h3>' +
        '<button type="button" class="fih-x" id="fihClose" aria-label="Close">✕</button></div>' +
        '<p class="fih-note">Everything in one place. Imports save to your account and sync across devices — you only need to do this once.</p>' +
        '<div class="fih-list">' + items + '</div>' +
      '</div>';
    document.body.appendChild(ov);

    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.closest('#fihClose')) { close(); return; }
      var card = e.target.closest('.fih-card');
      if (!card) return;
      var def = defs[+card.getAttribute('data-i')];
      if (def && typeof def.run === 'function') def.run();
    });
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); }
    });
  }

  window.openImportHub = open;

  /* ── Back-to-school banner ──────────────────────────────────────────
   * July–September: a dismissible dashboard banner surfaces the import hub
   * so new-year setup (classes, schedule, grades) is one tap away instead
   * of buried in Settings. Re-injects when the dashboard re-renders. */

  var BANNER_ID = 'fluxImportSeasonBanner';

  function bannerDismissKey() {
    return 'flux_import_banner_dismissed_' + new Date().getFullYear();
  }

  function bannerSeasonActive() {
    var m = new Date().getMonth(); // 6=Jul 7=Aug 8=Sep
    return m === 6 || m === 7 || m === 8;
  }

  function injectBanner() {
    /* #dashboard is only ever an educator's page in Personal mode — Work mode
       routes them to their role dashboard — and Personal mode is the planner
       for life outside school. A "new school year, import your classes"
       banner does not belong there. It could also land before the role had
       loaded, which put the student wording on a teacher's page. */
    if (isEducator()) {
      var stale = document.getElementById(BANNER_ID);
      if (stale) stale.remove();
      return;
    }
    if (!bannerSeasonActive()) return;
    try { if (localStorage.getItem(bannerDismissKey()) === '1') return; } catch (e) {}
    if (document.getElementById(BANNER_ID)) return;
    var dash = document.getElementById('dashboard');
    if (!dash || !dash.classList.contains('active')) return;
    var banner = document.createElement('div');
    banner.id = BANNER_ID;
    banner.className = 'fih-season-banner';
    banner.innerHTML =
      '<span class="fih-season-ico" aria-hidden="true"></span>' +
      '<span class="fih-season-text"><strong>New school year?</strong> ' +
      'Import your classes, schedule, and grades in one place — takes a minute.' +
      '</span>' +
      '<button type="button" class="fih-season-go" data-fih-go>Import now</button>' +
      '<button type="button" class="fih-season-x" data-fih-dismiss aria-label="Dismiss">✕</button>';
    banner.addEventListener('click', function (e) {
      if (e.target.closest('[data-fih-go]')) { open(); return; }
      if (e.target.closest('[data-fih-dismiss]')) {
        try { localStorage.setItem(bannerDismissKey(), '1'); } catch (err) {}
        banner.remove();
      }
    });
    dash.prepend(banner);
  }

  function watchDashboard() {
    var dash = document.getElementById('dashboard');
    if (!dash || !window.MutationObserver) return;
    var t = null;
    new MutationObserver(function () {
      if (document.getElementById(BANNER_ID) && !isEducator()) return;
      clearTimeout(t);
      t = setTimeout(injectBanner, 250);
    }).observe(dash, { childList: true, attributes: true, attributeFilter: ['class'] });
  }

  function bootBanner() {
    injectBanner();
    watchDashboard();
    setTimeout(injectBanner, 2500); // after first dashboard render settles
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootBanner);
  else bootBanner();
})();
