/* ============================================================================
   FLUX GLOW  ·  flux-glow.js
   The spotlight rim from landing2's "What's inside" cards, on every Flux app.

   A coloured light follows the pointer along the edge of nearby cards and
   blooms softly inside them. Same look as public/js/landing/spotlight-card.js
   (a port of the 21st.dev GlowCard), but it needs no markup: it finds cards by
   how they look — rounded, card-sized, with a border, fill or shadow — so new
   apps and partner pages get it just by loading this file.

   - Self-contained and dependency-free, like flux-hub.js: a plain script on
     the standalone pages and part of the features bundle in the planner.
   - Paints with the card's own ::before/::after, so it adds no elements. A
     card already using those pseudos gets one inert overlay <span> instead.
   - Only cards near the pointer are touched each frame. Touch-only devices
     (no hover) get nothing.
   - Opt out with data-no-glow on a card or any ancestor; opt in an element
     the heuristic misses with data-flux-glow (optionally ="blue|purple|...").
   ========================================================================== */
(function () {
  'use strict';
  if (window.FluxGlow) return;
  window.FluxGlow = { rescan: function () {} };
  if (!window.matchMedia || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  var HUES = { blue: 210, purple: 270, green: 140, orange: 30, red: 0 };
  var CYCLE = [210, 270, 140, 30, 0];
  var REACH = 170;   // px from a card's edge at which its rim starts to light
  var SPOT = 160;    // spotlight diameter, matches GlowCard "md"
  var SKIP_TAGS = { BUTTON: 1, INPUT: 1, TEXTAREA: 1, SELECT: 1, IMG: 1, CANVAS: 1, svg: 1, SVG: 1, VIDEO: 1,
    IFRAME: 1, LABEL: 1, SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1 };
  var CARD_TAGS = { DIV: 1, SECTION: 1, ARTICLE: 1, ASIDE: 1, LI: 1, A: 1, FIGURE: 1, FORM: 1, DETAILS: 1 };

  var RING = '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);' +
    '-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);';
  var LIGHT = 'radial-gradient(' + (SPOT * 0.5) + 'px circle at var(--fx-gx,-999px) var(--fx-gy,-999px),hsl(0 0% 100%/.5),transparent 100%),' +
    'radial-gradient(' + (SPOT * 0.75) + 'px circle at var(--fx-gx,-999px) var(--fx-gy,-999px),hsl(var(--fx-hue,210) 100% 60%),transparent 100%)';
  var CSS =
    '.fx-glow-rel{position:relative}' +
    '.fx-glow::before,.fx-glow::after,.fx-glow-layer,.fx-glow-layer::after{content:"";position:absolute;inset:-1px;border-radius:inherit;' +
      'pointer-events:none;box-sizing:border-box;z-index:1;transition:opacity .25s}' +
    // The sharp rim.
    '.fx-glow::before,.fx-glow-layer{padding:2px;' + RING + 'background:' + LIGHT + ';filter:brightness(1.8) saturate(1.3);opacity:var(--fx-o,0)}' +
    // The soft bloom just inside it.
    '.fx-glow::after,.fx-glow-layer::after{padding:8px;' + RING + 'background:' + LIGHT + ';filter:blur(12px);opacity:calc(var(--fx-o,0)*.7)}' +
    '.fx-glow-layer{display:block;inset:0}.fx-glow-layer::after{inset:0;opacity:.7}' +
    '@media (forced-colors: active){.fx-glow::before,.fx-glow::after,.fx-glow-layer{display:none}}';

  var cards = [];            // { el, host, lit }
  var known = new WeakSet();
  var count = 0;

  function alpha(color) {
    if (!color || color === 'transparent') return 0;
    var m = color.match(/rgba?\(([^)]+)\)/);
    if (!m) return 1;
    var p = m[1].split(/[\s,\/]+/).filter(Boolean);
    return p.length > 3 ? parseFloat(p[3]) : 1;
  }

  // Does this element look like a card? Cheap checks first; getComputedStyle last.
  function looksLikeCard(el) {
    if (el.hasAttribute('data-flux-glow')) return true;
    if (!CARD_TAGS[el.tagName]) return false;
    var w = el.offsetWidth, h = el.offsetHeight;
    if (w < 110 || h < 56) return false;
    if (w > Math.min(1100, innerWidth * 0.96) || h > Math.max(innerHeight * 0.95, 900)) return false;
    var cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.position === 'sticky' || cs.display === 'inline' || cs.visibility === 'hidden') return false;
    if (parseFloat(cs.borderTopLeftRadius) < 8) return false;
    var bordered = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && alpha(cs.borderTopColor) > 0.04;
    var filled = alpha(cs.backgroundColor) > 0.02 || cs.backgroundImage !== 'none';
    var raised = cs.boxShadow && cs.boxShadow !== 'none';
    return !!(bordered || filled || raised);
  }

  function adopt(el) {
    known.add(el);
    var name = el.getAttribute('data-flux-glow');
    var hue = HUES[name] != null ? HUES[name] : CYCLE[count++ % CYCLE.length];
    var host = el;
    if (getComputedStyle(el).position === 'static') el.classList.add('fx-glow-rel');
    if (getComputedStyle(el, '::before').content === 'none' && getComputedStyle(el, '::after').content === 'none') {
      el.classList.add('fx-glow');
    } else {
      // The card draws its own pseudos; light an overlay instead of fighting them.
      host = document.createElement('span');
      host.className = 'fx-glow-layer';
      host.setAttribute('aria-hidden', 'true');
      el.appendChild(host);
    }
    host.style.setProperty('--fx-hue', hue);
    cards.push({ el: el, host: host, lit: false });
  }

  // Inside a card we already light, or opted out? Then leave the subtree alone.
  function blocked(el) {
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      if (known.has(p) || (p.hasAttribute && (p.hasAttribute('data-no-glow') || p.hasAttribute('data-glow')))) return true;
    }
    return false;
  }

  // App chrome is not content: sidebars, top bars and footers stay plain.
  var CHROME = 'nav,header,footer,[role=navigation],[role=banner],[role=toolbar],[role=menu],[role=tablist],.sidebar,#sidebar';

  // Walk a subtree and light its cards. A box that holds two or more cards is
  // a grid or a dashboard, so its cards glow rather than the box; a card with
  // one card-like panel inside keeps the glow on the outside.
  function scan(root) {
    if (!root || root.nodeType !== 1 || !root.isConnected || blocked(root)) return;
    var found = [], lit = [];
    if (root !== document.body && looksLikeCard(root)) found.push(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        // A card lit by an earlier scan still counts, so its box never lights on a rescan.
        if (known.has(n)) { lit.push(n); return NodeFilter.FILTER_REJECT; }
        if (SKIP_TAGS[n.tagName] || n.hasAttribute('data-no-glow') || n.hasAttribute('data-glow') ||
            n.classList.contains('fx-glow-layer')) return NodeFilter.FILTER_REJECT;
        if (!n.getClientRects().length) return NodeFilter.FILTER_REJECT; // display:none subtree
        return looksLikeCard(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var n;
    while ((n = walker.nextNode())) found.push(n);
    if (!found.length) return;
    var inner = new Map(), holdsLit = new Set(), set = new Set(found);
    found.forEach(function (el) {
      for (var p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
        if (set.has(p)) inner.set(p, (inner.get(p) || 0) + 1);
      }
    });
    lit.forEach(function (el) {
      for (var p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) if (set.has(p)) holdsLit.add(p);
    });
    var kept = new Set();
    found.forEach(function (el) {
      if ((inner.get(el) || 0) >= 2 || holdsLit.has(el)) return;
      if (!el.hasAttribute('data-flux-glow') && el.closest(CHROME)) return;
      for (var p = el.parentElement; p; p = p.parentElement) if (kept.has(p) || known.has(p)) return;
      kept.add(el);
      adopt(el);
    });
  }

  /* ---- pointer → rims -------------------------------------------------- */
  var px = -1e4, py = -1e4, frame = 0;

  function paint() {
    frame = 0;
    // Read every rect first, then write: interleaving forces a layout per card.
    var rects = [];
    for (var i = cards.length - 1; i >= 0; i--) {
      if (!cards[i].el.isConnected) cards.splice(i, 1);
    }
    for (i = 0; i < cards.length; i++) rects.push(cards[i].el.getBoundingClientRect());
    for (i = 0; i < cards.length; i++) {
      var c = cards[i], r = rects[i];
      var dx = Math.max(r.left - px, 0, px - r.right);
      var dy = Math.max(r.top - py, 0, py - r.bottom);
      if (r.width > 0 && dx < REACH && dy < REACH) {
        var s = c.host.style;
        // The ::before layer sits 1px outside the card's box; the overlay sits inside it.
        var o = c.host === c.el ? 1 : 0;
        s.setProperty('--fx-gx', (px - r.left + o) + 'px');
        s.setProperty('--fx-gy', (py - r.top + o) + 'px');
        if (!c.lit) { s.setProperty('--fx-o', 1); c.lit = true; }
      } else if (c.lit) {
        c.host.style.setProperty('--fx-o', 0);
        c.lit = false;
      }
    }
  }
  function queue() { if (!frame) frame = requestAnimationFrame(paint); }
  function away() { px = py = -1e4; queue(); }

  addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    px = e.clientX; py = e.clientY; queue();
  }, { passive: true });
  addEventListener('scroll', queue, { passive: true, capture: true });
  document.addEventListener('pointerleave', away);
  addEventListener('blur', away);

  /* ---- finding cards, now and as apps render ---------------------------- */
  var pending = new Set(), timer = 0;
  var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 60); };

  function flush() {
    timer = 0;
    var roots = Array.from(pending);
    pending.clear();
    if (roots.indexOf(document.body) >= 0) roots = [document.body];
    roots.forEach(scan);
  }
  function later(root) {
    pending.add(root);
    if (!timer) timer = setTimeout(function () { idle(flush, { timeout: 800 }); }, 350);
  }

  function start() {
    var st = document.createElement('style');
    st.id = 'flux-glow-css';
    st.textContent = CSS;
    document.head.appendChild(st);
    later(document.body);
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var added = list[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var a = added[j];
          if (a.nodeType === 1 && !a.classList.contains('fx-glow-layer')) later(a);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
    // Tabs, screens and dialogs often reveal cards that were already in the page.
    document.addEventListener('click', function () { later(document.body); }, true);
    addEventListener('resize', function () { later(document.body); });
  }

  window.FluxGlow.rescan = function (root) { later(root || document.body); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
