/* ============================================================================
   FLUX SUITE  ·  flux-hub.js
   The shared product directory and one-tap link to it.

   The nine-dot control in each product links straight to suite.html (Flux Suite), where the
   full directory lives. PRODUCTS is shared with that page so every app is
   listed in one place.

   SELF-CONTAINED ON PURPOSE
   -------------------------
   grapher.html loads no bundles, no Supabase and no app CSS — that is the
   whole point of it: open it on a school computer, plot a practical, leave.
   So this file depends on nothing. It is a plain script in the grapher and a
   bundled one in the planner, and behaves identically in both.

   It mounts itself into any element carrying [data-flux-hub]. The attribute
   identifies the current app for the page chrome; the Hub link stays the same
   everywhere.
   ========================================================================== */
(function () {
  'use strict';

  /* One list, used by the Hub directory and the planner's Study tools shelf.
     Adding a product here puts it on both without duplicating product data in
     their markup. `group` places it in Flux Suite (GROUPS, below): the planner is
     the wide bar at the top, and every other group is a pill tab over a grid.
     The list is in display order within each.
     The data itself now lives in public/data/products.json; the build writes
     it to public/data/products.js (window.FluxProducts), which every page
     loads before this file. Edit the JSON and run npm run build:suite. */
  var GROUPS = (window.FluxProducts && window.FluxProducts.groups) || [];
  var PRODUCTS = (window.FluxProducts && window.FluxProducts.products) || [];

  /** PRODUCTS minus any the owner has hidden from this viewer (flux-app-visibility.js).
      PRODUCTS itself stays complete: the owner's control lists from it. */
  function visibleProducts() {
    var v = window.FluxAppVisibility;
    return PRODUCTS.filter(function (p) {
      if (p.ownerOnly) return !!(v && v.isOwner());
      return !(v && v.isHidden(p.id));
    });
  }

  /* The one escape for product text: the switcher and the Suite (via
     FluxHub.esc) both use it. */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Split screen needs room for two apps; below this it is not offered and
     split.html falls back to the left app on its own. */
  var SPLIT_MIN = 900;
  function wideEnough() {
    var w = window.innerWidth;
    try { w = window.top.innerWidth; } catch (e) { /* other origin: use our own */ }
    return w >= SPLIT_MIN;
  }

  function mount(host) {
    if (!host || host.getAttribute('data-flux-hub-ready') === '1') return;
    host.setAttribute('data-flux-hub-ready', '1');
    host.classList.add('fxhub');

    host.innerHTML =
      '<a class="fxhub-btn" href="suite.html" aria-label="Open Flux Suite" title="Open Flux Suite">'
      + '<span class="fxhub-btn-mark" aria-hidden="true">'
      + '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">'
      + '<circle cx="5" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="5" r="2"/>'
      + '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>'
      + '<circle cx="5" cy="19" r="2"/><circle cx="12" cy="19" r="2"/><circle cx="19" cy="19" r="2"/>'
      + '</svg></span>'
      + '<span class="fxhub-btn-label">Flux</span>'
      + '</a>'
      + '<button type="button" class="fxhub-more" aria-haspopup="true" aria-expanded="false" aria-label="Switch app" title="Switch app">'
      + '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
      + '</button>';
  }

  /* ── The quick switcher ───────────────────────────────────────────────
     The chevron beside the Flux button lists every app as a real link, so a
     plain click switches, and Cmd/Ctrl/middle-click opens a new tab as on any
     link. Each row also has its own "open in a new tab" button, and on wide
     screens there is Split screen (split.html). Built on each open, so apps
     hidden or shown by Owner Controls since the page loaded are up to date. */
  var menuEl = null, menuBtn = null;
  var NEWTAB_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
  var SPLIT_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/></svg>';

  function closeMenu(refocus) {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    if (menuBtn) {
      menuBtn.setAttribute('aria-expanded', 'false');
      if (refocus) menuBtn.focus();
    }
    menuBtn = null;
  }

  function openMenu(btn) {
    closeMenu(false);
    var host = btn.closest('[data-flux-hub]');
    var current = host ? host.getAttribute('data-flux-hub') : '';
    var newTab = !installed();
    var rows = visibleProducts().map(function (p) {
      var here = p.id === current;
      /* A product's own logo where it has one (Synara, Aorta), and a class per
         product so its tile can be framed in its own colours. */
      return '<div class="fxhub-row fxhub-row--' + esc(p.id) + '">'
        + '<a class="fxhub-item fxhub-item--' + esc(p.id) + '" role="menuitem" href="' + esc(p.href) + '"' + (here ? ' aria-current="page"' : '') + '>'
        + '<span class="fxhub-item-mark" aria-hidden="true">' + (p.logo || p.mark) + '</span>'
        + '<span class="fxhub-item-name">' + esc(p.name) + '</span></a>'
        + (newTab ? '<a class="fxhub-newtab" role="menuitem" href="' + esc(p.href) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(p.name) + ' in a new tab" title="Open in new tab">' + NEWTAB_SVG + '</a>' : '')
        + '</div>';
    }).join('');
    var split = '';
    if (wideEnough()) {
      var left = PRODUCTS.some(function (p) { return p.id === current; }) ? current : 'planner';
      split = '<a class="fxhub-split" role="menuitem" target="_top" href="split.html?left=' + encodeURIComponent(left) + '">'
        + SPLIT_SVG + '<span>Split screen</span></a>';
    }
    var m = document.createElement('div');
    m.className = 'fxhub-menu';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', 'Flux apps');
    m.innerHTML = rows + split
      + '<a class="fxhub-all" role="menuitem" href="suite.html">All of Flux Suite</a>';
    document.body.appendChild(m);
    // Fixed to the button, so no overflow:hidden toolbar can clip it.
    var r = btn.getBoundingClientRect();
    var w = m.offsetWidth;
    var left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    m.style.left = Math.max(8, left) + 'px';
    m.style.top = (r.bottom + 6) + 'px';
    m.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 18) + 'px';
    menuEl = m;
    menuBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    var first = m.querySelector('.fxhub-item');
    if (first) first.focus();
  }

  // Capture phase: the planner stops clicks bubbling.
  document.addEventListener('click', function (e) {
    var t = e.target;
    var btn = t && t.closest && t.closest('.fxhub-more');
    if (btn) {
      e.preventDefault();
      if (menuBtn === btn) closeMenu(false); else openMenu(btn);
      return;
    }
    if (menuEl && !menuEl.contains(t)) closeMenu(false);
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!menuEl) return;
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var items = [].slice.call(menuEl.querySelectorAll('a'));
    var i = items.indexOf(document.activeElement);
    e.preventDefault();
    var n = e.key === 'ArrowDown' ? i + 1 : i - 1;
    items[(n + items.length) % items.length].focus();
  }, true);
  window.addEventListener('resize', function () { closeMenu(false); });
  // Opening a link in a new tab leaves this page open: put the menu away.
  document.addEventListener('visibilitychange', function () { if (document.hidden) closeMenu(false); });

  /* The planner has two hosts (desktop top bar, phone avatar row) and shows
     one at a time: mount only the one on screen, and look again when the
     window is resized across the breakpoint. */
  function mountAll() {
    var hosts = document.querySelectorAll('[data-flux-hub]');
    for (var i = 0; i < hosts.length; i++) {
      var shown = true;
      try { shown = getComputedStyle(hosts[i]).display !== 'none'; } catch (e) { /* no layout yet */ }
      if (shown) mount(hosts[i]);
    }
  }
  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(mountAll, 200);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountAll);
  } else {
    mountAll();
  }
  /* The planner rebuilds its chrome after boot, so the mount point can appear
     later than this script runs. One retry pass costs nothing and saves the
     hub silently never showing up there. */
  setTimeout(mountAll, 1200);

  /* Added to a phone's home screen, Flux runs as an app, and a link that opens
     a new window leaves it for Safari's pop-up sheet: a white bar across the
     top and no way back to the planner but closing it. Between Flux's own
     pages it stays in the app instead — every one of them has this switcher
     to come back by. In a normal browser tab, new windows are left alone. */
  function installed() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true;
    } catch (e) { return false; }
  }
  /* Other ways of linking to an app, beyond <id>.html. Shared in spirit with
     flux-app-visibility.js's ALSO; keep the two in step. */
  var ALIAS = { grapher: ['graph/'], synara: ['synara-welcome.html'], aorta: ['aorta-project.html', 'aorta-tracker.html'], jrep: ['jrep-portal.html'] };
  function isFluxPage(href) {
    try {
      var u = new URL(href, location.href);
      if (u.origin !== location.origin) return false;
      var path = u.pathname.replace(/\.html$/, '').replace(/\/$/, '');
      return PRODUCTS.some(function (p) {
        return [p.href].concat(ALIAS[p.id] || []).some(function (n) {
          var t = '/' + n.replace(/\/$/, '').replace(/\.html$/, '');
          return path.slice(-t.length) === t;
        });
      });
    } catch (e) { return false; }
  }
  function openPage(href) {
    if (installed() && isFluxPage(href)) location.href = href;
    else window.open(href, '_blank', 'noopener');
  }
  // Capture phase, for the same reason as the menu: the planner stops clicks bubbling.
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest && e.target.closest('a[target="_blank"][href]');
    if (!a || !installed() || !isFluxPage(a.href)) return;
    e.preventDefault();
    location.href = a.href;
  }, true);

  /* ── Printing where the browser cannot ───────────────────────────────
     A web app saved to an iPhone or iPad home screen has no printing at all:
     window.print() there simply does nothing, so the grapher's and the
     periodic table's Print buttons failed without a word on Azfer's phone
     (2026-10-01). There, the page hands an image of what would have printed
     to the phone's Share sheet, which has Print in it. Everywhere else the
     browser prints as before. */
  function canPrint() {
    var ua = navigator.userAgent || '';
    var apple = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    return typeof window.print === 'function' && !(apple && installed());
  }
  /** Give a PNG to the Share sheet (Print is in it), or save it where sharing
      files is not possible. Resolves 'shared', 'saved' or 'cancelled'. Call it
      straight from the tap: Safari only opens the sheet for a fresh one. */
  function printImage(blob, fileName, title) {
    function save() {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return 'saved';
    }
    var file = null;
    try { file = new File([blob], fileName, { type: blob.type || 'image/png' }); } catch (e) { /* very old browser */ }
    if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: title || fileName })
        .then(function () { return 'shared'; }, function (e) { return e && e.name === 'AbortError' ? 'cancelled' : save(); });
    }
    return Promise.resolve(save());
  }

  /* ── The Flux mark on everything that prints ─────────────────────────
     Every page of the suite loads this file, so it puts a faint Flux logo in
     the bottom corner of every printed page from here — the planner's
     reading log and quizzes, the grapher, the periodic table, Tutor, Synara's
     safety card, or plain Ctrl+P on any app. Paper only: nothing changes on
     screen. The logo is drawn for a dark background, so on paper it prints as
     a light grey silhouette; it sits in the corner because behind the content
     it would be hidden by filled cells and get in the way of reading. It is
     its own element, not body::before, because the planner and Tutor already
     use body::before for their backgrounds. Both bundled (public/bundles/) and
     plain (public/js/) copies of this file sit one folder below public/. */
  var LOGO_URL = (function () {
    try { return new URL('../flux-planner-logo.png', document.currentScript.src).href; } catch (e) { return 'public/flux-planner-logo.png'; }
  })();
  (function installPrintMark() {
    if (document.getElementById('fluxPrintMark')) return;
    var st = document.createElement('style');
    st.id = 'fluxPrintMark';
    // html:root body > div#… outranks every "hide all of body but my sheet"
    // print rule in the suite (the strongest is (1,1,2)).
    st.textContent = '#fluxPrintMarkEl{display:none}'
      + '@media print{html:root body>div#fluxPrintMarkEl{display:block!important;visibility:visible!important;position:fixed;'
      + 'right:12mm;bottom:12mm;width:30mm;height:30mm;margin:0;padding:0;border:0;'
      + 'background:url("' + LOGO_URL + '") center/contain no-repeat;filter:grayscale(1) brightness(0);opacity:.12;'
      + '-webkit-print-color-adjust:exact;print-color-adjust:exact;pointer-events:none;z-index:2147483647}}';
    (document.head || document.documentElement).appendChild(st);
    var add = function () {
      if (document.getElementById('fluxPrintMarkEl') || !document.body) return;
      var el = document.createElement('div');
      el.id = 'fluxPrintMarkEl';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    };
    if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
    // Fetched now, so a print a moment after the page opens has it ready.
    try { new Image().src = LOGO_URL; } catch (e) { /* no images */ }
  })();
  /** The same mark for a page printed from its own window or frame, which
      this file does not run in: put it anywhere in that page's body. */
  function printMarkHTML() {
    return '<img src="' + LOGO_URL + '" alt="" style="position:fixed;right:12mm;bottom:12mm;width:30mm;height:30mm;object-fit:contain;'
      + 'filter:grayscale(1) brightness(0);opacity:.12;-webkit-print-color-adjust:exact;print-color-adjust:exact;pointer-events:none">';
  }
  /** The same mark on a picture made for printing or saving (the grapher's
      and Pixel's PNGs, and the image a home-screen app prints through the
      Share sheet): a small Flux tile and name in the bottom-right corner. It
      is drawn, not loaded, so it is there the moment the picture is made. */
  function markCanvas(cv) {
    var g = cv.getContext('2d');
    var W = cv.width, H = cv.height, s = Math.max(16, Math.round(Math.min(W, H) * 0.03));
    var pad = Math.round(s * 0.8), x = W - pad - s, y = H - pad - s;
    var dark = false;
    try {
      var px = g.getImageData(Math.max(0, x - s * 4), y, 1, 1).data;
      dark = px[3] > 0 && (px[0] * 0.299 + px[1] * 0.587 + px[2] * 0.114) < 128;
    } catch (e) { /* tainted canvas: assume paper */ }
    g.save();
    g.globalAlpha = 0.55;
    g.fillStyle = '#0b0f1a';
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, s, s, s * 0.24); else g.rect(x, y, s, s);
    g.fill();
    g.fillStyle = '#7fe3ff';
    g.font = '800 ' + Math.round(s * 0.6) + 'px -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('F', x + s / 2, y + s / 2 + 1);
    g.fillStyle = dark ? '#eaf1ff' : '#333';
    g.font = '700 ' + Math.round(s * 0.5) + 'px -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
    g.textAlign = 'right';
    g.fillText('Flux', x - s * 0.3, y + s / 2 + 1);
    g.restore();
    return cv;
  }

  window.FluxHub = { esc: esc, mount: mount, SPLIT_MIN: SPLIT_MIN, mountAll: mountAll, openPage: openPage, PRODUCTS: PRODUCTS, visibleProducts: visibleProducts, GROUPS: GROUPS, canPrint: canPrint, printImage: printImage, markCanvas: markCanvas, printMarkHTML: printMarkHTML };
})();
