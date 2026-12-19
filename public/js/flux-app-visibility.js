/* ============================================================================
   FLUX  ·  flux-app-visibility.js
   Hides the apps the owner has hidden (table flux_hidden_apps, changed from
   Owner Controls → Hide apps) from everyone but the owner and the people the
   owner has given a role that lets them see it (Owner Controls → Roles,
   tables flux_roles and flux_role_members). That is how a partner previews
   their own app before it is public.

   Loaded as a plain blocking script at the top of <head> on every page that
   can link to an app, before anything can paint. It depends on nothing,
   because most Flux apps run signed out with no Supabase library.

   THREE JOBS
   - Links and copy: one <style> hides every link to a hidden app and anything
     tagged data-flux-app="<id>". CSS also covers whatever the planner draws
     later, with nothing to re-run.
   - Direct URLs: a page that declares data-app="<id>" on this script tag goes
     to Flux Suite instead of opening while that app is hidden.
   - The directory: flux-hub.js and suite.html ask isHidden().

   WHAT THIS CANNOT DO
   GitHub Pages serves every file to anyone, so this hides an app from people
   using the site. It does not conceal the files, and someone determined can
   switch this script off in their own browser. The database enforces who may
   CHANGE the list, not who can fetch a page.

   IT FAILS OPEN
   If the list cannot be fetched and this device has never seen it, the page
   opens. A school network blocking Supabase must not take every Flux app down.

   ROLES
   A signed-in viewer's own permissions come from flux_my_permissions(), sent
   with their session token, and are cached per account. "app:<id>" lets them
   see that app and "apps:all" every hidden app. Other pages ask can() for the
   rest of the role permissions (planner tabs, site mode, tester mode). If the
   answer cannot be fetched, the cached grants for that same account are used.

   ONE DELIBERATE EXCEPTION
   A device with Synara medicines or seizures saved on it keeps Synara, and one
   with Aorta readings or medicines keeps Aorta, and one with Lumen Companion
   medicines or appointments keeps Lumen. That
   person already uses it, so there is no secret to keep from them, and locking
   them out of their emergency card could hurt someone.
   ========================================================================== */
(function () {
  'use strict';

  var SB_URL = window.FluxSB.url;
  var SB_ANON = window.FluxSB.anon;
  var SESSION_KEY = window.FluxSB.sessionKey;
  var OWNER_UID = window.FluxSB.ownerUid;
  var CACHE_KEY = 'flux_hidden_apps_v1';
  var GRANTS_KEY = 'flux_my_permissions_v1';
  var HOLD_MS = 1500;

  /* Other ways of linking to an app, beyond <id>.html. Synara's welcome page
     and the partner program are all about it, so they go with it. */
  var ALSO = {
    grapher: { pages: ['graph/'], hashes: ['#grapher'] },
    synara: { pages: ['synara-welcome.html', 'partners.html'], hashes: [] },
    aorta: { pages: ['aorta-project.html', 'aorta-tracker.html'], hashes: [] },
    lumen: { pages: ['lumen-companion.html'], hashes: [] },
    jrep: { pages: ['jrep-portal.html'], hashes: [] },
  };

  var root = document.documentElement;
  var script = document.currentScript;
  var declaresPage = !!(script && script.hasAttribute('data-app'));
  var pageApp = declaresPage ? script.getAttribute('data-app') : '';
  var ids = [];
  var grants = [];

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }

  function session() {
    var s = readJSON(SESSION_KEY);
    return s && s.user && s.user.id ? s : null;
  }

  function isOwner() {
    var s = session();
    return !!(s && s.user.id === OWNER_UID);
  }

  /* Planner tabs the owner can hide (Owner Controls › Planner tabs), and so the
     ones a role can show again. Owner Controls and Settings › Your roles both
     read this list. */
  var PLANNER_TABS = [
    ['calendar', 'Calendar'], ['school', 'School Info'], ['canvas', 'Connect'], ['notes', 'Notebook'],
    ['timer', 'Time'], ['profile', 'Profile'], ['goals', 'College Prep'], ['mood', 'Mood'],
    ['toolbox', 'Study tools'], ['readingLog', 'Reading log'],
  ];
  var FIXED_PERMISSIONS = {
    'apps:all': 'See every hidden app',
    'tabs:all': 'See every hidden planner tab',
    'site:maintenance': 'Use Flux during maintenance',
    'site:read_only': 'Keep saving while Flux is read-only',
    'posting:lockdown': 'Post while posting is paused',
    'posting:slow': 'Skip slow-downs',
    'perk:tester': 'Tester mode',
    'jrep:mentor': 'JREP mentor',
    'jrep:director': 'JREP director',
    'jrep:schedule': 'Edit the JREP schedule',
  };

  /** A permission in plain words, e.g. 'tab:mood' → 'See the Mood tab'. */
  function describe(key) {
    if (FIXED_PERMISSIONS[key]) return FIXED_PERMISSIONS[key];
    var id = String(key).slice(String(key).indexOf(':') + 1);
    if (key.indexOf('tab:') === 0) {
      var tab = PLANNER_TABS.filter(function (t) { return t[0] === id; })[0];
      return 'See the ' + (tab ? tab[1] : id) + ' tab';
    }
    if (key.indexOf('app:') === 0) {
      var products = (window.FluxHub && window.FluxHub.PRODUCTS) || [];
      var app = products.filter(function (p) { return p.id === id; })[0];
      return 'See ' + (app ? app.name : id);
    }
    return key;
  }

  /** Does this viewer hold a role permission? */
  function can(perm) {
    return grants.indexOf(perm) >= 0;
  }

  /** Given a role that shows this app? */
  function hasGrant(id) {
    return can('apps:all') || can('app:' + id)
      // JREP's mentors, director and schedule editors set up before it launches.
      || (id === 'jrep' && (can('jrep:mentor') || can('jrep:director') || can('jrep:schedule')));
  }

  /* Synara has the emergency card; Aorta has a family's logged readings and
     medicines (aorta_bp_v1, one entry per person in `people`). A device that
     already holds either keeps the app. */
  function hasOwnRecords(id) {
    if (id === 'synara') {
      var d = readJSON('synara.v2');
      return !!(d && ((d.meds && d.meds.length) || (d.seizures && d.seizures.length)));
    }
    if (id === 'lumen') {
      var l = readJSON('lumen.companion.v1');
      return !!(l && ((l.meds && l.meds.length) || (l.appts && l.appts.length)));
    }
    if (id === 'aorta') {
      var a = readJSON('aorta_bp_v1');
      return !!(a && Array.isArray(a.people) && a.people.some(function (p) {
        return p && ((p.readings && p.readings.length) || (p.meds && p.meds.length));
      }));
    }
    return false;
  }

  /** Hidden from the person looking at this page? */
  function isHidden(id) {
    return ids.indexOf(id) >= 0 && !isOwner() && !hasGrant(id) && !hasOwnRecords(id);
  }

  /* Ids and page names become CSS attribute values: escape quotes and
     backslashes so a bad id from the database cannot break out of the rule. */
  function cssAttr(s) { return String(s).replace(/(["\\])/g, '\\$1'); }

  function selectorsFor(rawId) {
    var id = cssAttr(rawId);
    var also = ALSO[rawId] || { pages: [], hashes: [] };
    var out = ['[data-flux-app~="' + id + '"]'];
    var pages = [rawId + '.html'].concat(also.pages);
    /* Each page also has a short address without .html (fluxplanner.app/synara). */
    pages = pages.concat(pages.filter(function (p) { return /\.html$/.test(p); }).map(function (p) { return p.replace(/\.html$/, ''); }));
    pages.map(cssAttr).forEach(function (page) {
      out.push(
        'a[href="' + page + '"]',
        'a[href^="' + page + '?"]',
        'a[href^="' + page + '#"]',
        'a[href$="/' + page + '"]'
      );
    });
    also.hashes.forEach(function (hash) { out.push('a[href="' + hash + '"]'); });
    return out;
  }

  function applyStyle() {
    var el = document.getElementById('fluxHiddenApps');
    if (!el) {
      el = document.createElement('style');
      el.id = 'fluxHiddenApps';
      (document.head || root).appendChild(el);
    }
    var sel = ids.filter(isHidden).map(selectorsFor).reduce(function (a, b) { return a.concat(b); }, []);
    el.textContent = sel.length ? sel.join(',') + '{display:none!important}' : '';
  }

  function hold() { root.style.visibility = 'hidden'; }
  function release() { root.style.removeProperty('visibility'); }
  function settlePage() {
    // Resolved from this script's own address, so pages in sub-folders
    // (jrep/landing1/) land on the real Suite and not a missing one.
    if (pageApp && isHidden(pageApp)) location.replace(script && script.src ? new URL('../../suite.html', script.src).href : 'suite.html');
    else release();
  }

  function setIds(next, announce, alsoChanged) {
    var changed = alsoChanged || next.slice().sort().join() !== ids.slice().sort().join();
    ids = next;
    applyStyle();
    if (announce && changed) {
      try { window.dispatchEvent(new CustomEvent('flux-app-visibility')); } catch (e) { /* very old browser */ }
    }
  }

  /* Grants belong to one account: a cached answer for anyone else is ignored. */
  function cachedGrants() {
    var s = session();
    var c = readJSON(GRANTS_KEY);
    return s && c && c.uid === s.user.id && Array.isArray(c.perms) ? c.perms : [];
  }

  function refreshGrants() {
    var s = session();
    if (!s || !s.access_token || isOwner()) {
      grants = cachedGrants();
      return Promise.resolve(grants);
    }
    return fetch(SB_URL + '/rest/v1/rpc/flux_my_permissions', {
      method: 'POST',
      headers: { apikey: SB_ANON, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' },
      body: '{}',
      cache: 'no-store',
    }).then(function (res) {
      if (!res.ok) throw new Error('flux_my_permissions ' + res.status);
      return res.json();
    }).then(function (perms) {
      grants = Array.isArray(perms) ? perms : [];
      try { localStorage.setItem(GRANTS_KEY, JSON.stringify({ uid: s.user.id, perms: grants })); } catch (e) { /* storage blocked */ }
      return grants;
    }, function () {
      grants = cachedGrants();
      return grants;
    });
  }

  function refreshList() {
    return fetch(SB_URL + '/rest/v1/flux_hidden_apps?select=app_id', {
      headers: { apikey: SB_ANON, Authorization: 'Bearer ' + SB_ANON },
      cache: 'no-store',
    }).then(function (res) {
      if (!res.ok) throw new Error('flux_hidden_apps ' + res.status);
      return res.json();
    }).then(function (rows) {
      var next = rows.map(function (r) { return r.app_id; });
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch (e) { /* storage blocked */ }
      return next;
    });
  }

  /* Both answers, then one repaint. A failed list keeps what was known. */
  function refresh() {
    var before = grants.slice().sort().join();
    var list = refreshList();
    return Promise.all([list.catch(function () { return ids; }), refreshGrants()]).then(function (got) {
      var grantsChanged = grants.slice().sort().join() !== before;
      setIds(got[0], true, grantsChanged);
      return list;
    });
  }

  window.FluxAppVisibility = {
    isHidden: isHidden,
    isOwner: isOwner,
    /** Given a role that shows this app, whether or not it is hidden. */
    hasGrant: hasGrant,
    /** Any role permission, e.g. can('tab:mood') or can('perk:tester'). */
    can: can,
    describe: describe,
    PLANNER_TABS: PLANNER_TABS,
    /** Everything on the list, whoever is looking: for the owner's own view. */
    hiddenIds: function () { return ids.slice(); },
    refresh: refresh,
  };

  /* Local development and the tests stay off the production list, or hiding an
     app for real would fail every test of it. The visibility tests opt in. */
  var host = location.hostname;
  var local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (local && !window.__FLUX_APP_VIS_TEST) return;

  var cached = readJSON(CACHE_KEY);
  var known = Array.isArray(cached);
  grants = cachedGrants();
  setIds(known ? cached : [], false);

  /* Wait for the real answer, briefly, only when this page might have to leave:
     the first visit on this device, or the last answer said hidden. Asking
     rather than trusting that answer means nobody is bounced once it is shown again.
     Everyone else opens at once and is re-checked behind the scenes. */
  /* A page whose app can never be hidden (the Suite directory) has nothing to
     wait for: asking would only blank it. data-no-hold says so. */
  var holdsPage = declaresPage && !(script && script.hasAttribute('data-no-hold'));
  var mustAsk = holdsPage && !isOwner() && (!known || (pageApp && isHidden(pageApp)));
  var timer = 0;
  if (mustAsk) {
    hold();
    timer = setTimeout(settlePage, HOLD_MS);
  }
  refresh().then(function () {
    clearTimeout(timer);
    settlePage();
  }, function () {
    clearTimeout(timer);
    settlePage();
  });
})();
