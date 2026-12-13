/* ─────────────────────────────────────────────────────────────────────────
 * Flux polish — behaviour for public/css/flux-polish.css. Plain script, no
 * dependencies, safe to load on any page (defer). See the CSS for the list.
 *
 * Exposes window.FluxPolish.swap(button, label) so a page's own copy handler
 * can animate its "Copied" state, and .shake(el) for a field with an error.
 *
 * On-screen checks run on scroll rather than through IntersectionObserver,
 * for the reason in flux-scroll-story.js: the observer never fires in a page
 * the browser isn't painting (preview panes, some in-app browsers).
 * ────────────────────────────────────────────────────────────────────────*/
(function () {
  'use strict';
  if (window.FluxPolish) return;
  var reduce = false;
  try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
  var fine = false;
  try { fine = matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (_) {}

  /* Headline words: wrap each word of every text node, keeping inner markup. */
  function words(root) {
    if (reduce || root.hasAttribute('data-fx-done')) return;
    root.setAttribute('data-fx-done', '');
    var i = 0;
    (function walk(node) {
      [].slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var parts = n.textContent.split(/(\s+)/), frag = document.createDocumentFragment();
          parts.forEach(function (p) {
            if (!p) return;
            if (/^(\s+|[.,!?;:]+)$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
            var w = document.createElement('span'), s = document.createElement('span');
            w.className = 'fx-w'; s.textContent = p; s.style.setProperty('--i', i++);
            w.appendChild(s); frag.appendChild(w);
          });
          n.parentNode.replaceChild(frag, n);
        } else if (n.nodeType === 1 && !/^(SVG|IMG|BR)$/i.test(n.nodeName)) {
          // Gradient text (background-clip:text) breaks if split per word: move it as one piece.
          var cs = getComputedStyle(n);
          if (/text/.test(cs.backgroundClip + cs.webkitBackgroundClip)) {
            var w = document.createElement('span'), s = document.createElement('span');
            w.className = 'fx-w'; s.style.setProperty('--i', i++);
            n.parentNode.replaceChild(w, n); s.appendChild(n); w.appendChild(s);
          } else walk(n);
        }
      });
    })(root);
    pending.push({ el: root, run: function () { root.classList.add('fx-go'); } });
  }

  /* Count-up when on screen. data-fx-count holds the final text, e.g. "2512". */
  var pending = [];
  function count(el) {
    var target = el.getAttribute('data-fx-count') || el.textContent;
    var m = String(target).match(/^(\D*?)(\d[\d,]*)(\D*)$/);
    if (!m || reduce) return;
    var to = parseInt(m[2].replace(/,/g, ''), 10), comma = m[2].indexOf(',') >= 0;
    el.textContent = m[1] + '0' + m[3];
    pending.push({ el: el, run: function () {
      var t0 = performance.now(), dur = Math.min(1600, 600 + to * 2);
      (function step(t) {
        var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4), v = Math.round(to * e);
        el.textContent = m[1] + (comma ? v.toLocaleString('en-US') : v) + m[3];
        if (k < 1) requestAnimationFrame(step); else el.classList.add('fx-landed');
      })(t0);
    } });
  }
  function check() {
    var vh = innerHeight;
    pending = pending.filter(function (p) {
      var r = p.el.getBoundingClientRect();
      if (r.width && r.top < vh * .9 && r.bottom > 0) { p.run(); return false; }
      return true;
    });
  }

  /* 3D tilt, mouse only. */
  function tilt(el) {
    if (reduce || !fine || el.__fxTilt) return;
    el.__fxTilt = true;
    var max = parseFloat(el.getAttribute('data-fx-tilt')) || 6;
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.classList.add('fx-tilting');
      el.style.setProperty('--fx-ry', ((x - .5) * max * 2).toFixed(2) + 'deg');
      el.style.setProperty('--fx-rx', ((.5 - y) * max * 2).toFixed(2) + 'deg');
      el.style.setProperty('--fx-gx', (x * 100).toFixed(1) + '%');
      el.style.setProperty('--fx-gy', (y * 100).toFixed(1) + '%');
    });
    el.addEventListener('pointerleave', function () {
      el.classList.remove('fx-tilting');
      el.style.setProperty('--fx-rx', '0deg'); el.style.setProperty('--fx-ry', '0deg');
    });
  }

  /* Label swap, e.g. Copy → Copied ✓ → Copy. */
  var CHECK = '<svg class="fx-check" viewBox="0 0 14 14" aria-hidden="true"><path pathLength="1" d="M2.5 7.5l3 3 6-7"/></svg>';
  function swap(btn, label, ms) {
    var was = btn.__fxWas || btn.textContent.trim();
    btn.__fxWas = was;
    btn.classList.add('fx-swap');
    // Labels go in as text, never as HTML; only the fixed tick SVG is markup.
    function put(text, tick) {
      var s = document.createElement('span');
      s.className = 'fx-lbl fx-in';
      if (tick) s.innerHTML = CHECK;
      s.appendChild(document.createTextNode(text));
      btn.textContent = ''; btn.appendChild(s);
    }
    put(label, true);
    clearTimeout(btn.__fxT);
    btn.__fxT = setTimeout(function () {
      put(was, false);
      btn.__fxWas = null;
    }, ms || 1600);
  }
  function shake(el) {
    el.classList.remove('fx-shake'); void el.offsetWidth; el.classList.add('fx-shake');
    setTimeout(function () { el.classList.remove('fx-shake'); }, 450);
  }

  /* Confetti: pieces thrown up from a point, falling with spin. Colours come
     from the page (pass them), so each site keeps its own palette. */
  function confetti(x, y, colors, n) {
    if (reduce || !document.body.animate) return;
    colors = colors && colors.length ? colors : [getComputedStyle(document.body).color];
    n = n || 36;
    for (var k = 0; k < n; k++) {
      var b = document.createElement('i');
      b.className = 'fx-bit'; b.style.background = colors[k % colors.length];
      if (k % 3 === 0) { b.style.borderRadius = '50%'; b.style.height = '8px'; }
      document.body.appendChild(b);
      var a = -Math.PI / 2 + (Math.random() - .5) * 2.1, v = 160 + Math.random() * 240;
      var dx = Math.cos(a) * v, dy = Math.sin(a) * v, r = (Math.random() - .5) * 900;
      b.animate([
        { transform: 'translate(' + x + 'px,' + y + 'px) rotate(0)', opacity: 1 },
        { transform: 'translate(' + (x + dx * .8) + 'px,' + (y + dy * .8) + 'px) rotate(' + r * .6 + 'deg)', opacity: 1, offset: .45 },
        { transform: 'translate(' + (x + dx) + 'px,' + (y + dy + 320) + 'px) rotate(' + r + 'deg)', opacity: 0 }
      ], { duration: 1300 + Math.random() * 600, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = (function (el) { return function () { el.remove(); }; })(b);
    }
  }

  /* Search field with a clear button whose text dissolves letter by letter. */
  var X = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8"/></svg>';
  function clearable(input) {
    if (input.__fxClear) return;
    input.__fxClear = true;
    var wrap = document.createElement('span'); wrap.className = 'fx-clearwrap';
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'fx-clearbtn'; btn.setAttribute('aria-label', 'Clear'); btn.innerHTML = X;
    wrap.appendChild(btn);
    function sync() { wrap.classList.toggle('fx-has', !!input.value); }
    input.addEventListener('input', sync); sync();
    btn.addEventListener('click', function () {
      var val = input.value; if (!val) return;
      if (!reduce) {
        var cs = getComputedStyle(input), g = document.createElement('span');
        g.className = 'fx-ghost';
        g.style.left = (parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) + input.offsetLeft) + 'px';
        g.style.font = cs.font; g.style.color = cs.color; g.style.letterSpacing = cs.letterSpacing;
        val.split('').forEach(function (ch, i) {
          var c = document.createElement('span'); c.textContent = ch;
          c.style.setProperty('--i', i); c.style.setProperty('--dx', ((Math.random() - .5) * 18).toFixed(1) + 'px');
          g.appendChild(c);
        });
        wrap.appendChild(g);
        setTimeout(function () { g.remove(); }, 520 + val.length * 14);
      }
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
  }

  /* Checklist: each <li> gets a real checkbox; all ticked = confetti. */
  var TICK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path pathLength="1" d="M2.5 7.5l3 3 6-7"/></svg>';
  function checklist(ul) {
    if (ul.__fxList) return;
    ul.__fxList = true;
    var items = [].slice.call(ul.children);
    items.forEach(function (li) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'fx-cb'; b.setAttribute('role', 'checkbox'); b.setAttribute('aria-checked', 'false');
      b.setAttribute('aria-label', li.textContent.trim()); b.innerHTML = TICK;
      li.insertBefore(b, li.firstChild);
      li.addEventListener('click', function (e) {
        if (e.target.closest('a')) return;
        var on = b.getAttribute('aria-checked') !== 'true';
        b.setAttribute('aria-checked', String(on));
        var done = items.every(function (x) { return x.firstChild.getAttribute('aria-checked') === 'true'; });
        if (on && done) {
          var r = b.getBoundingClientRect(), col = (ul.getAttribute('data-fx-checklist') || '').split(',').filter(Boolean);
          confetti(r.left + r.width / 2, r.top, col);
          ul.dispatchEvent(new CustomEvent('fx-complete', { bubbles: true }));
        }
      });
    });
  }

  function scan(root) {
    root = root || document;
    [].forEach.call(root.querySelectorAll('[data-fx-words]'), words);
    [].forEach.call(root.querySelectorAll('[data-fx-count]:not([data-fx-seen])'), function (el) { el.setAttribute('data-fx-seen', ''); count(el); });
    [].forEach.call(root.querySelectorAll('[data-fx-tilt]'), tilt);
    [].forEach.call(root.querySelectorAll('input[data-fx-clear]'), clearable);
    [].forEach.call(root.querySelectorAll('[data-fx-checklist]'), checklist);
    // A page can tilt elements it renders itself: <html data-fx-tilt-all=".card">.
    var sel = document.documentElement.getAttribute('data-fx-tilt-all');
    if (sel) [].forEach.call(root.querySelectorAll(sel), function (el) { if (!el.hasAttribute('data-fx-tilt')) el.setAttribute('data-fx-tilt', '4'); tilt(el); });
    check();
  }

  var q = false;
  function onScroll() { if (q) return; q = true; requestAnimationFrame(function () { q = false; check(); }); setTimeout(function () { if (q) { q = false; check(); } }, 120); }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  addEventListener('load', function () { scan(); });

  window.FluxPolish = { scan: scan, swap: swap, shake: shake, confetti: confetti };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
})();
