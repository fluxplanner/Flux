/* ============================================================================
   FLUX · flux-infinity-flight.js   (landing.html, "The Flux loop")
   A 3D fly-through along the Flux ∞: the logo's figure-8 becomes a track,
   one loop passing over the other like the logo's two strands, and every
   Flux app sits on it as a page. Scrolling flies the camera along the track;
   at the end it is back where it started.

   Plain CSS 3D, no library. Each piece of track and each page is one element
   placed with matrix3d; per frame only the world's transform changes, plus
   which pieces are hidden (anything behind the camera, or too far away).

   Progress comes from flux-scroll-story.js: the section is [data-fs] and
   hears 'fs-progress' (0 → 1). With reduced motion, or no 3D, the stations
   show as an ordinary grid of cards instead (.ifl.is-static).

   Styles: public/css/flux-infinity-flight.css.
   ========================================================================== */
(function () {
  'use strict';
  if (window.FluxInfinityFlight) return;

  /* The stops on the loop, in order. hue walks the logo's gradient. */
  var STATIONS = [
    { word: 'Plan', app: 'Flux Planner', href: 'index.html', hue: 198, kind: 'week',
      line: 'Canvas assignments land on one calendar, and big ones are split into a little each day.',
      notes: ['Due Friday → finished Thursday', 'Synced from Canvas'] },
    { word: 'Learn', app: 'Flux Tutor', href: 'teacher.html', hue: 212, kind: 'guide',
      line: 'Notes in, study guide out: outline, key terms, practice questions and a read-aloud overview.',
      notes: ['Every answer cites your notes', 'Listen while you walk'] },
    { word: 'Remember', app: 'Flux Flashcards', href: 'flashcards.html', hue: 228, kind: 'cards',
      line: 'Learn, write, match and test modes, with the cards you miss coming back sooner.',
      notes: ['Spaced repetition', 'Import from Quizlet'] },
    { word: 'Graph', app: 'Flux Grapher', href: 'grapher.html', hue: 244, kind: 'graph',
      line: 'Plot anything, drag sliders, find intercepts, and do statistics on real data.',
      notes: ['Sliders and tables', 'Regression and stats'] },
    { word: 'Speak', app: 'Flux Lingo', href: 'translate.html', hue: 258, kind: 'verbs',
      line: 'Every tense of every Spanish and French verb, read aloud, with practice against the clock.',
      notes: ['Irregulars highlighted', 'Find a verb from any form'] },
    { word: 'Create', app: 'Flux Pixel', href: 'pixel.html', hue: 272, kind: 'canvas',
      line: 'Draw and label diagrams, alone or live with a friend, and print them clean.',
      notes: ['Share live', 'Labels that stay put'] },
    { word: 'Teach', app: 'Flux for teachers', href: 'index.html', hue: 288, kind: 'list',
      line: 'Classes, assignments and announcements in one workspace, beside your own planner.',
      notes: ['Post to every class', 'Your week, planned too'] },
    { word: 'Breathe', app: 'Focus & balance', href: 'index.html', hue: 186, kind: 'ring',
      line: 'Pomodoro focus, a daily check-in and a breathing exercise for the heavy weeks.',
      notes: ['Focus timer', 'Mood check-in'] },
  ];

  /* ── Geometry ─────────────────────────────────────────────────────────
     A lemniscate of Bernoulli on the floor, with height sin(t): the two
     crossings (t = π/2 and 3π/2) are 2·RISE apart, so one loop flies over
     the other. CSS axes: x right, y DOWN, z toward the viewer. */
  var A = 2600;            // half-width of the ∞
  var RISE = 900;          // height of each crossing above / below the middle
  var WIDTH = 980;         // track width
  var SEGMENTS = 180;
  var CAM_UP = 720, CAM_BACK = 760, LOOK_AHEAD = 1500;
  var FAR = 6200;          // nothing farther than this is drawn

  function point(t) {
    var s = Math.sin(t), c = Math.cos(t), d = 1 + s * s;
    return [A * c / d, -RISE * s, A * s * c / d];
  }
  /* Arc-length table, so the camera moves at an even speed. */
  var SAMPLES = 2400, table = [], total = 0;
  (function () {
    var prev = point(0);
    table.push({ t: 0, s: 0 });
    for (var i = 1; i <= SAMPLES; i++) {
      var t = i / SAMPLES * Math.PI * 2, p = point(t);
      total += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      table.push({ t: t, s: total });
      prev = p;
    }
  })();
  function tAt(dist) {
    dist = ((dist % total) + total) % total;
    var lo = 0, hi = table.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (table[mid].s < dist) lo = mid; else hi = mid; }
    var a = table[lo], b = table[hi], f = (dist - a.s) / ((b.s - a.s) || 1);
    return a.t + (b.t - a.t) * f;
  }
  function at(dist) { return point(tAt(dist)); }

  var UP = [0, -1, 0];
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  /** Where the track is at a distance, and which way it runs. */
  function frame(dist) {
    var p = at(dist), f = norm(sub(at(dist + 6), at(dist - 6)));
    var r = norm(cross(UP, f));
    var u = cross(f, r);
    return { p: p, f: f, r: r, u: u };
  }
  function fix(n) { return Math.abs(n) < 1e-9 ? 0 : +n.toFixed(4); }

  /* An element of size w × h lying on the track at `dist`, `lift` above it,
     `side` to the right of the middle. Its top edge faces forward, so text
     reads the right way up as the camera flies on. */
  function placeMatrix(dist, w, h, lift, side) {
    var fr = frame(dist);
    var c = add(add(fr.p, mul(fr.u, lift || 0)), mul(fr.r, side || 0));
    var x = fr.r, y = mul(fr.f, -1), z = fr.u;
    var o = sub(sub(c, mul(x, w / 2)), mul(y, h / 2));
    return { m: 'matrix3d(' + [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1].map(fix).join(',') + ')', c: c };
  }

  /** A matrix3d that lays a w × h element exactly over the track between
   *  distances d0 and d1. A flat rectangle on a bend leaves teeth on the
   *  outside of the curve; this maps the element's corners onto the four
   *  real corners instead (a square-to-quad homography in the stretch's own
   *  plane, Heckbert 1989), so the pieces meet with no gap and no overlap. */
  function segMatrix(d0, d1, mid, w, h) {
    var fr = frame(mid), half = WIDTH / 2;
    var X = fr.r, Y = mul(fr.f, -1), N = fr.u;
    var a = frame(d0), b = frame(d1);
    var q = [sub(b.p, mul(b.r, half)), add(b.p, mul(b.r, half)), add(a.p, mul(a.r, half)), sub(a.p, mul(a.r, half))];
    var o = q[0];
    var x = q.map(function (p) { return dot(sub(p, o), X); });
    var y = q.map(function (p) { return dot(sub(p, o), Y); });
    var dx1 = x[1] - x[2], dx2 = x[3] - x[2], dx3 = x[0] - x[1] + x[2] - x[3];
    var dy1 = y[1] - y[2], dy2 = y[3] - y[2], dy3 = y[0] - y[1] + y[2] - y[3];
    var den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    var g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    var A1 = x[1] - x[0] + g * x[1], B1 = x[3] - x[0] + k * x[3], C1 = x[0];
    var A2 = y[1] - y[0] + g * y[1], B2 = y[3] - y[0] + k * y[3], C2 = y[0];
    // Element pixels (u, v) → plane (px, py, 0, w), as a 4 × 4 by rows.
    var L = [[A1 / w, B1 / h, 0, C1], [A2 / w, B2 / h, 0, C2], [0, 0, 1, 0], [g / w, k / h, 0, 1]];
    // The plane → the world.
    var Bm = [[X[0], Y[0], N[0], o[0]], [X[1], Y[1], N[1], o[1]], [X[2], Y[2], N[2], o[2]], [0, 0, 0, 1]];
    var M = [0, 1, 2, 3].map(function (r) {
      return [0, 1, 2, 3].map(function (c) { return Bm[r][0] * L[0][c] + Bm[r][1] * L[1][c] + Bm[r][2] * L[2][c] + Bm[r][3] * L[3][c]; });
    });
    var cols = [];
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) cols.push(+M[r][c].toFixed(6));
    return 'matrix3d(' + cols.join(',') + ')';
  }

  /* ── The page for each station: a small mock of the app. ───────────── */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mock(st) {
    switch (st.kind) {
      case 'week':
        return '<div class="ifl-week">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(function (d, i) {
          var blocks = ['Research', 'Outline', 'Draft', 'Edit', 'Due ✓'];
          return '<div><b>' + d + '</b><i>' + blocks[i] + '</i>' + (i % 2 ? '<i class="alt">Problem set</i>' : '') + '</div>';
        }).join('') + '</div>';
      case 'guide':
        return '<div class="ifl-guide"><b>Cell respiration</b><span></span><span></span><span class="s"></span><em>Key terms · 12</em><span></span><span class="s"></span></div>';
      case 'cards':
        return '<div class="ifl-cards"><div class="c1">mitochondria</div><div class="c2">the cell\'s power station</div><div class="c3">ATP</div></div>';
      case 'graph':
        return '<svg class="ifl-graph" viewBox="0 0 300 150" aria-hidden="true"><path class="ax" d="M10 75H290M150 8V142"/><path class="g1" d="M10 140C80 140 110 20 150 20S220 140 290 140"/><path class="g2" d="M10 120L290 30"/><circle cx="196" cy="58" r="6"/></svg>';
      case 'verbs':
        return '<div class="ifl-verbs"><b>tener</b>' + ['tengo', 'tienes', 'tiene', 'tenemos', 'tenéis', 'tienen'].map(function (f, i) {
          return '<span' + (i === 3 || i === 4 ? '' : ' class="irr"') + '>' + f + '</span>';
        }).join('') + '</div>';
      case 'canvas':
        return '<svg class="ifl-draw" viewBox="0 0 300 150" aria-hidden="true"><circle cx="110" cy="78" r="46"/><circle cx="110" cy="78" r="16" class="n"/><path d="M126 78h82M138 42l58-14"/><text x="214" y="82">nucleus</text><text x="200" y="30">membrane</text></svg>';
      case 'list':
        return '<div class="ifl-list"><span><i></i>Period 3 · Biology</span><span><i></i>Lab write-up · 24 handed in</span><span><i></i>Quiz Friday · posted</span><span><i></i>Your planner · 3 left today</span></div>';
      default:
        return '<div class="ifl-ring"><i></i><b>25:00</b><span>Focus</span></div>';
    }
  }

  function mount(section) {
    var stage = section.querySelector('.ifl-stage');
    var world = section.querySelector('.ifl-world');
    var hud = section.querySelector('.ifl-hud');
    if (!stage || !world) return;

    var reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    var can3d = !!(window.CSS && CSS.supports && CSS.supports('transform-style', 'preserve-3d'));

    /* The station cards are also the plain version, and what a screen
       reader reads: one list, built once. */
    var list = section.querySelector('.ifl-static');
    if (list) {
      list.innerHTML = STATIONS.map(function (st) {
        return '<li class="ifl-scard" style="--h:' + st.hue + '"><a href="' + esc(st.href) + '">'
          + '<span class="ifl-sword">' + esc(st.word) + '</span><b>' + esc(st.app) + '</b><p>' + esc(st.line) + '</p></a></li>';
      }).join('');
    }
    if (reduce || !can3d) { section.classList.add('is-static'); return; }

    function hueAt(d) {
      var x = d / total * STATIONS.length - 0.12;
      var k = Math.floor(x), f = x - k, n = STATIONS.length;
      var a = STATIONS[((k % n) + n) % n].hue, b = STATIONS[(((k + 1) % n) + n) % n].hue;
      return Math.round(a + (b - a) * f);
    }

    /* Track: one element per stretch, warped onto that stretch's real
       corners (segMatrix), a hair longer each way so joins never show. */
    var segLen = total / SEGMENTS, pieces = [], html = '', H = Math.round(segLen);
    for (var i = 0; i < SEGMENTS; i++) {
      var d = (i + 0.5) * segLen;
      html += '<div class="ifl-seg' + (i % 4 === 0 ? ' tick' : '') + '" style="width:' + WIDTH + 'px;height:' + H + 'px;--h:' + hueAt(d)
        + ';transform:' + segMatrix(d - segLen / 2 - 0.6, d + segLen / 2 + 0.6, d, WIDTH, H) + '"></div>';
      pieces.push({ c: at(d) });
    }
    /* Stations: the big word on the floor, the page after it, and two notes
       standing off the track's edges. */
    var stationAt = [];
    STATIONS.forEach(function (st, k) {
      var sd = (k + 0.62) / STATIONS.length * total;
      stationAt.push(sd);
      var w = placeMatrix(sd - 760, WIDTH * 0.92, 220, 14, 0);
      html += '<div class="ifl-word" style="--h:' + st.hue + ';width:' + (WIDTH * 0.92) + 'px;height:220px;transform:' + w.m + '">' + esc(st.word) + '</div>';
      pieces.push({ c: w.c });
      var pg = placeMatrix(sd, 760, 470, 40, 0);
      html += '<a class="ifl-page" tabindex="-1" href="' + esc(st.href) + '" style="--h:' + st.hue + ';transform:' + pg.m + '">'
        + '<header><span class="dot"></span><b>' + esc(st.app) + '</b><span class="go">Open →</span></header>'
        + '<div class="ifl-mock">' + mock(st) + '</div><p>' + esc(st.line) + '</p></a>';
      pieces.push({ c: pg.c });
      st.notes.forEach(function (n, j) {
        var side = (j ? 1 : -1) * (WIDTH / 2 + 250);
        var nm = placeMatrix(sd - 120 + j * 260, 400, 90, 20, side);
        html += '<div class="ifl-note" style="--h:' + st.hue + ';transform:' + nm.m + '"><i></i>' + esc(n) + '</div>';
        pieces.push({ c: nm.c });
      });
    });
    world.innerHTML = html;
    var els = [].slice.call(world.children);
    pieces.forEach(function (p, n) { p.el = els[n]; p.hidden = false; });

    /* The stops down the left, the current one lit; each jumps there. */
    var hudLinks = [];
    if (hud) {
      hud.innerHTML = STATIONS.map(function (st, k) {
        return '<li><button type="button" data-k="' + k + '" style="--h:' + st.hue + '">' + esc(st.word) + '</button></li>';
      }).join('');
      hudLinks = [].slice.call(hud.querySelectorAll('button'));
      hud.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-k]');
        if (!b) return;
        var p = Math.max(0, (stationAt[+b.dataset.k] - 300) / total);
        var span = section.offsetHeight - window.innerHeight;
        window.scrollTo({ top: window.scrollY + section.getBoundingClientRect().top + p * span, behavior: 'smooth' });
      });
    }

    var persp = 900, last = 0;
    function draw(prog) {
      var dist = prog * total + 40;
      var cam = frame(dist);
      var eye = add(sub(cam.p, mul(cam.f, CAM_BACK)), mul(UP, CAM_UP));
      var target = add(at(dist + LOOK_AHEAD), mul(UP, 40));
      var f = norm(sub(target, eye));
      var r = norm(cross(UP, f));
      var dn = cross(r, f);
      var m = [r[0], dn[0], -f[0], 0, r[1], dn[1], -f[1], 0, r[2], dn[2], -f[2], 0,
        -dot(r, eye), -dot(dn, eye), dot(f, eye), 1].map(fix);
      world.style.transform = 'translateZ(' + persp + 'px) matrix3d(' + m.join(',') + ')';

      /* Hide what is behind the camera (CSS would draw it huge and inside
         out) and what is too far to read. */
      for (var n = 0; n < pieces.length; n++) {
        var q = pieces[n], depth = dot(sub(q.c, eye), f);
        var hide = depth < 60 || depth > FAR;
        if (hide !== q.hidden) { q.hidden = hide; q.el.style.visibility = hide ? 'hidden' : ''; }
        if (!hide) q.el.style.opacity = depth > FAR * 0.6 ? Math.max(0, (FAR - depth) / (FAR * 0.4)).toFixed(2) : '';
      }

      var k = -1;
      for (var s = 0; s < stationAt.length; s++) if (dist >= stationAt[s] - 900) k = s;
      hudLinks.forEach(function (b, j) {
        b.classList.toggle('is-on', j === k);
        if (j === k) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      });
      section.style.setProperty('--ifl-h', k >= 0 ? STATIONS[k].hue : 198);
    }

    function size() {
      persp = Math.round(Math.max(300, Math.min(1100, stage.clientWidth * 0.75)));
      stage.style.perspective = persp + 'px';
    }
    size();
    window.addEventListener('resize', function () { size(); draw(last); });
    section.addEventListener('fs-progress', function (e) { last = e.detail || 0; draw(last); });
    /* flux-scroll-story.js may already have sent the progress (a reload
       halfway down keeps its place), and only sends again on a change. */
    last = parseFloat(section.style.getPropertyValue('--p')) || 0;
    draw(last);
  }

  function boot() { document.querySelectorAll('[data-ifl]').forEach(mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
  window.FluxInfinityFlight = { stations: STATIONS, length: function () { return total; } };
})();
