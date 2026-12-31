/* ════════════════════════════════════════════════════════════════════════════
 * FluxI18nDOM — self-controlled full-page translator (no third-party widget).
 *
 * Why this exists: the dot-keyed FluxI18n dictionary only covers ~5% of the UI,
 * and the Google Translate widget couldn't reliably translate Flux's dynamic,
 * heavily-observed DOM. This module owns translation end to end:
 *
 *   1. STATIC: reverse-map FluxI18n.STRINGS (which already ships real es/fr/ar
 *      translations) into source-English → target-phrase dictionaries, then
 *      translate matching text nodes directly.
 *   2. LIVE: a cooperative MutationObserver re-translates nodes Flux renders
 *      after the initial pass. We tag translated nodes + skip our own writes to
 *      avoid feedback loops.
 *
 * Only the built-in dictionary is used and nothing leaves the device. It used to
 * send every phrase it did not know to Flux AI by itself, and could not tell a
 * label from a task name, a class or a message, so it sent those too. Phrases
 * the dictionary lacks stay in English.
 *
 * Translation is reversible: we stash each node's original English in a WeakMap,
 * so switching back to English restores source text without a reload.
 *
 * Public API on window.FluxI18nDOM:
 *   .translatePage(locale?)   translate the whole document to locale (or current)
 *   .restoreEnglish()         undo all translations in place
 *   .refresh()                re-run on current locale (after big re-renders)
 *   .stats()                  { applied, missed, misses }  (debugging)
 * ──────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  // Left by the version that sent phrases to Flux AI; it can hold people's own text.
  const OLD_AI_CACHE = /flux_i18n_aicache_v1_/;

  // Attributes/props whose *value* is user-visible and worth translating.
  const ATTR_TARGETS = ['placeholder', 'title', 'aria-label'];

  // Skip these elements entirely (code, math, user data, controls we shouldn't touch).
  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'INPUT',
    'SELECT', 'OPTION', 'NOSCRIPT', 'SVG', 'PATH', 'CANVAS', 'VIDEO', 'AUDIO',
  ]);
  // Skip subtrees marked do-not-translate, monospace data, and wherever other people's words are shown.
  const SKIP_SELECTOR = [
    '[data-no-i18n]', '[translate="no"]', '.notranslate', '.mono', '[contenteditable="true"]', '#aiInput', '.ai-input-field',
    // staff messages
    '.fsm-msg-bubble', '.fsm-msg-sender', '.fsm-convo-title', '.fsm-convo-preview', '.fsm-thread-title', '.fsm-person-name',
    // message previews, submissions and announcements
    '.msg-preview', '.tmsg-name', '.tmsg-preview', '.tsub-student', '.tsub-task', '.tann-title', '.tdue-title', '.ca-title',
    // classes, counselors, appointments and meeting notes
    '.class-name', '.class-meta', '.counselor-name', '.counselor-bio', '.appt-reason', '.appt-notes', '.cm-note-title', '.cm-note-body',
    '[data-mn-id]', '.ao-walk-name', '.ao-walk-meta', '.ao-sub-name', '.ao-sub-cover', '.ao-sub-meta', '.ao-dir-name', '.ao-dir-meta',
    // names of people, tasks and notes
    '#sidebarName', '#mobName', '.task-text', '.note-title', '.dash-mob-task-name', '.flux-gap-row-name', '.task-folder',
  ].join(', ');

  const originals = new WeakMap();   // textNode → original English
  const attrOriginals = new WeakMap(); // element → { attr: originalValue }
  let _observer = null;
  let _currentLocale = 'en-US';
  let _dict = null;                  // active source→target map
  let _stats = { applied: 0, missed: 0 };
  let _misses = new Set();           // uncovered English phrases (for stats)
  let _writing = false;             // guard so observer ignores our own writes

  /* ───────── helpers ───────── */

  function fi() { return window.FluxI18n; }
  function localeEnabled() {
    try { return !!(fi() && fi().enabled && fi().enabled()); } catch (_) { return false; }
  }
  function norm(s) {
    // Normalize whitespace for matching but remember original spacing separately.
    return String(s).replace(/\s+/g, ' ').trim();
  }

  /* ───────── reverse-map dictionary builder ─────────
     FluxI18n.STRINGS is { localeId: { dotKey: phrase } }. The 'en-US' table is
     the source. For a target locale, map en phrase → target phrase for every
     key present in BOTH tables (and actually different). Placeholders like
     {n} are preserved because we only match keys whose phrase has no vars, OR
     we treat them as opaque (skip phrases containing { } to avoid mangling). */
  function buildDict(localeId) {
    const S = fi() && fi().STRINGS;
    if (!S || !S['en-US'] || !S[localeId]) return new Map();
    const en = S['en-US'];
    const tgt = S[localeId];
    const map = new Map();
    Object.keys(tgt).forEach((key) => {
      const enPhrase = en[key];
      const tgtPhrase = tgt[key];
      if (typeof enPhrase !== 'string' || typeof tgtPhrase !== 'string') return;
      if (enPhrase === tgtPhrase) return;            // untranslated key — skip
      if (/\{[a-z0-9_]+\}/i.test(enPhrase)) return;  // has vars — skip (risky to match)
      const k = norm(enPhrase);
      if (k.length < 2) return;
      // Prefer the first mapping; don't let a later duplicate English phrase win.
      if (!map.has(k)) map.set(k, tgtPhrase);
    });
    return map;
  }

  /* ───────── text people wrote ─────────
     A task called "Close" or a class called "Study" is a name, not a button,
     and stays as it was typed. SKIP_SELECTOR covers the places that show other
     people's words; for the person's own, a phrase that is about to be
     translated is first looked up in their planner. */
  const OWN_FIELDS = ['tasks', 'notes', 'classes', 'events', 'weeklyEvents', 'habits', 'goals', 'colleges',
    'extras', 'ecSchools', 'ecGoals', 'schoolInfo', 'profile', 'teacherClasses', 'teacherNotes', 'readingLog',
    'flashDecks', 'countdown', 'smartLists', 'citationHelper', 'timeTools', 'mindMapTasks', 'recurringSeries'];
  const OWN_PROPS = /^(name|title|text|label|subject|teacher|room|location|notes?|body|desc|description|front|back|author|quote|school|counselor|locker|students|subtasks)$/;
  let _own = null;                 // phrases the person wrote; rebuilt for each pass that needs it

  function ownPhrases() {
    if (_own) return _own;
    const out = new Set();
    const take = (v, wrote, depth) => {
      if (typeof v === 'string') { if (wrote && v.length <= 200) out.add(norm(v)); return; }
      if (!v || typeof v !== 'object' || depth > 6) return;
      if (Array.isArray(v)) v.forEach((x) => take(x, wrote, depth + 1));
      else Object.keys(v).forEach((k) => take(v[k], OWN_PROPS.test(k), depth + 1));
    };
    try {
      const data = typeof window.getCloudPayload === 'function' ? window.getCloudPayload() : {};
      OWN_FIELDS.forEach((k) => take(data[k], false, 0));
    } catch (_) {}
    _own = out;
    return out;
  }

  /* ───────── core: translate one text string ───────── */

  function translateText(text, dict) {
    const key = norm(text);
    if (!key) return null;
    // Don't translate pure numbers, codes, times, single punctuation.
    if (/^[\d\s.,:;!?%$#@()\-+/*=]+$/.test(key)) return null;
    if (dict.has(key) && !ownPhrases().has(key)) { _stats.applied++; return reSpace(text, dict.get(key)); }
    _stats.missed++;
    _misses.add(key);
    return null;
  }

  // Preserve leading/trailing whitespace of the original node text.
  function reSpace(original, translated) {
    const lead = (original.match(/^\s*/) || [''])[0];
    const trail = (original.match(/\s*$/) || [''])[0];
    return lead + translated + trail;
  }

  /* ───────── DOM walking ───────── */

  // For text-node content: skip inert tags + do-not-translate subtrees.
  function shouldSkip(node) {
    let el = node.nodeType === 3 ? node.parentElement : node;
    while (el) {
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (el.matches && el.matches(SKIP_SELECTOR)) return true;
      el = el.parentElement;
    }
    return false;
  }

  // For attributes (placeholder/title/aria-label): form controls like INPUT and
  // SELECT have translatable *attribute values* even though we skip their text
  // content. Only honor the do-not-translate selector + a few truly inert tags.
  const ATTR_SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'SVG', 'PATH', 'CANVAS']);
  function shouldSkipAttrs(el) {
    let cur = el;
    while (cur) {
      if (ATTR_SKIP_TAGS.has(cur.tagName)) return true;
      if (cur.matches && cur.matches(SKIP_SELECTOR)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function walkAndTranslate(root, dict) {
    if (!root) return;
    // 1) Text nodes
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (shouldSkip(n)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const textNodes = [];
    let cur;
    while ((cur = tw.nextNode())) textNodes.push(cur);
    textNodes.forEach((n) => {
      if (!originals.has(n)) originals.set(n, n.nodeValue);
      const src = originals.get(n);
      const out = translateText(src, dict);
      if (out != null && out !== n.nodeValue) n.nodeValue = out;
    });

    // 2) Attributes on elements (form controls included — see shouldSkipAttrs)
    const elTW = document.createTreeWalker(root.nodeType === 1 ? root : document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode(el) {
        if (shouldSkipAttrs(el)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const els = [];
    if (root.nodeType === 1) els.push(root);
    let e;
    while ((e = elTW.nextNode())) els.push(e);
    els.forEach((el) => {
      ATTR_TARGETS.forEach((attr) => {
        const v = el.getAttribute && el.getAttribute(attr);
        if (!v || !v.trim()) return;
        let store = attrOriginals.get(el);
        if (!store) { store = {}; attrOriginals.set(el, store); }
        if (!(attr in store)) store[attr] = v;
        const out = translateText(store[attr], dict);
        if (out != null && out !== v) el.setAttribute(attr, out.trim());
      });
    });
  }

  /* ───────── public: translate / restore ───────── */

  function translatePage(localeArg) {
    const locale = localeArg || (fi() && fi().getLocale && fi().getLocale()) || 'en-US';
    _currentLocale = locale;
    if (/^en/i.test(locale)) { restoreEnglish(); startObserver(); return; }
    if (!localeEnabled()) return;
    _dict = buildDict(locale);
    _stats = { applied: 0, missed: 0 };
    _misses = new Set();
    _own = null;
    _writing = true;
    try { walkAndTranslate(document.body, _dict); } finally { _writing = false; }
    startObserver();
  }

  function restoreEnglish() {
    // Flip locale FIRST so the live observer stops re-translating mid-restore.
    _currentLocale = 'en-US';
    _writing = true;
    try {
      // Restore text nodes — we can't enumerate a WeakMap, so re-walk and look up.
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      let n;
      while ((n = tw.nextNode())) {
        if (originals.has(n)) {
          const orig = originals.get(n);
          if (n.nodeValue !== orig) n.nodeValue = orig;
        }
      }
      const elTW = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, null);
      let el;
      while ((el = elTW.nextNode())) {
        const store = attrOriginals.get(el);
        if (store) {
          Object.keys(store).forEach((attr) => {
            if (el.getAttribute(attr) !== store[attr]) el.setAttribute(attr, store[attr]);
          });
        }
      }
    } finally { _writing = false; }
  }

  function refresh() {
    translatePage(_currentLocale);
  }

  /* ───────── live observer ───────── */

  function startObserver() {
    if (_observer || !window.MutationObserver) return;
    // B5.2: handler unchanged — but it rides the shared FluxDomWalker instead
    // of a second document-wide characterData observer.
    const handler = (mutations) => {
      if (_writing) return;                 // ignore our own writes
      if (/^en/i.test(_currentLocale)) return;
      if (!_dict) return;
      const roots = new Set();
      mutations.forEach((m) => {
        if (m.type === 'childList') {
          m.addedNodes.forEach((node) => {
            if (node.nodeType === 1 || node.nodeType === 3) roots.add(node);
          });
        } else if (m.type === 'characterData' && m.target) {
          roots.add(m.target);
        }
      });
      if (!roots.size) return;
      _own = null;
      _writing = true;
      try {
        roots.forEach((node) => {
          if (node.nodeType === 3) {
            if (shouldSkip(node)) return;
            if (!originals.has(node)) originals.set(node, node.nodeValue);
            const out = translateText(originals.get(node), _dict);
            if (out != null && out !== node.nodeValue) node.nodeValue = out;
          } else {
            walkAndTranslate(node, _dict);
          }
        });
      } finally { _writing = false; }
    };
    if (window.FluxDomWalker && FluxDomWalker.subscribe('i18n-dom', handler)) {
      _observer = { disconnect: () => FluxDomWalker.unsubscribe('i18n-dom') };
      return;
    }
    _observer = new MutationObserver(handler);
    _observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  /* ───────── wire to locale changes + boot ───────── */

  document.addEventListener('flux-locale-change', (e) => {
    const loc = (e && e.detail && e.detail.locale) || (fi() && fi().getLocale && fi().getLocale());
    translatePage(loc);
  });

  function forgetOldAiCache() {
    try { Object.keys(localStorage).filter((k) => OLD_AI_CACHE.test(k)).forEach((k) => localStorage.removeItem(k)); } catch (_) {}
  }

  function boot() {
    forgetOldAiCache();
    if (!localeEnabled()) return;
    const loc = (fi() && fi().getLocale && fi().getLocale()) || 'en-US';
    if (!/^en/i.test(loc)) {
      // Defer slightly so first render settles before we translate.
      setTimeout(() => translatePage(loc), 400);
    } else {
      startObserver(); // ready for an in-session switch
    }
  }

  window.FluxI18nDOM = {
    translatePage,
    restoreEnglish,
    refresh,
    stats: () => ({ ..._stats, misses: _misses.size }),
    _buildDict: buildDict, // exposed for tests
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
