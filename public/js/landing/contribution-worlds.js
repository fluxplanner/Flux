/*
 * Contribution worlds — a year of finished tasks as a small 3D board you can turn.
 * Inspired by the 21st.dev "Contribution Worlds" (three.js); this is a dependency-free canvas version.
 * Themes: stacks (stone cairns), garden (trees), porcelain (glazed tiles). Drag to rotate.
 *
 * ContributionWorlds(host, { days:[{date:Date, count:number}], theme })
 */
(function () {
  'use strict';
  var THEMES = {
    stacks: { label: 'Stacks', base: '#2b2b30', lv: ['#3a3a40', '#8b8478', '#a89f8f', '#c9bfab', '#ece4d2'], note: 'One stone per task. Busy days stack high.' },
    garden: { label: 'Garden', base: '#1d3a24', lv: ['#24452c', '#2f7a3d', '#3fb950', '#56d364', '#a5f3a1'], note: 'Every day you finish something, a tree grows.' },
    porcelain: { label: 'Porcelain', base: '#1a2340', lv: ['#202a4d', '#3554b8', '#5b7fe0', '#9bb4ff', '#eef2ff'], note: 'Glazed tiles, deeper blue for busier days.' }
  };
  function shade(hex, f) {
    var v = parseInt(hex.slice(1), 16), r = v >> 16, g = (v >> 8) & 255, b = v & 255;
    return 'rgb(' + Math.round(r * f) + ',' + Math.round(g * f) + ',' + Math.round(b * f) + ')';
  }
  function level(c) { return c === 0 ? 0 : c < 3 ? 1 : c < 6 ? 2 : c < 9 ? 3 : 4; }

  window.ContributionWorlds = function (host, o) {
    var days = o.days, theme = o.theme || 'garden', angle = -0.62, tilt = 0.5;
    var weeks = Math.ceil(days.length / 7);
    var total = 0, best = days[0], cur = 0, longest = 0, run = 0, active = 0;
    days.forEach(function (d) {
      total += d.count; if (d.count > best.count) best = d;
      if (d.count) { active++; run++; longest = Math.max(longest, run); } else run = 0;
    });
    for (var i = days.length - 1; i >= 0 && days[i].count; i--) cur++;
    var fmt = function (d) { return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };

    host.innerHTML =
      '<div class="cw-top"><div><b>' + total.toLocaleString() + ' tasks finished in the last year</b>' +
      '<div class="cw-stats"><span>Current streak<b>' + cur + ' days</b></span><span>Longest streak<b>' + longest + ' days</b></span>' +
      '<span>Busiest day<b>' + best.count + ' on ' + fmt(best.date) + '</b></span><span>Active days<b>' + active + ' of ' + days.length + '</b></span></div></div>' +
      '<div class="cw-tabs" role="tablist" aria-label="World"></div></div>' +
      '<canvas class="cw-cv" role="img" aria-label="A 3D board of a year of finished tasks"></canvas>' +
      '<div class="cw-foot"><span class="cw-note"></span><span class="cw-hint">Drag to turn it · <button type="button" class="cw-reset">Reset view</button></span></div>';
    var tabs = host.querySelector('.cw-tabs'), cv = host.querySelector('.cw-cv'), cx = cv.getContext('2d'), note = host.querySelector('.cw-note');
    Object.keys(THEMES).forEach(function (k) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = THEMES[k].label; b.setAttribute('role', 'tab');
      b.addEventListener('click', function () { theme = k; paintTabs(); draw(); });
      tabs.appendChild(b);
    });
    function paintTabs() {
      [].forEach.call(tabs.children, function (b, i) { var on = Object.keys(THEMES)[i] === theme; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      note.textContent = THEMES[theme].note;
    }

    var W, H, S;
    function size() {
      var dpr = Math.min(devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      S = Math.min(W / (weeks * 1.05), H / 9); // world unit in px
    }
    // world (x along weeks, y along weekdays, z up) → screen
    function P(x, y, z) {
      var c = Math.cos(angle), s = Math.sin(angle), rx = x * c - y * s, ry = x * s + y * c;
      return [W / 2 + rx * S, H * 0.52 + ry * S * tilt - z * S];
    }
    function quad(pts, fill) {
      cx.beginPath(); cx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) cx.lineTo(pts[i][0], pts[i][1]);
      cx.closePath(); cx.fillStyle = fill; cx.fill();
    }
    // An axis-aligned box: draws top and the two faces turned toward the viewer.
    function box(x, y, z, w, d, h, col) {
      var x0 = x - w / 2, x1 = x + w / 2, y0 = y - d / 2, y1 = y + d / 2, z1 = z + h;
      var c = Math.cos(angle), s = Math.sin(angle);
      // a face is visible when its outward normal points toward +screen-y (toward the viewer)
      if (s < 0) quad([P(x1, y0, z), P(x1, y1, z), P(x1, y1, z1), P(x1, y0, z1)], shade(col, 0.72)); // +x face
      else quad([P(x0, y0, z), P(x0, y1, z), P(x0, y1, z1), P(x0, y0, z1)], shade(col, 0.72));
      if (c > 0) quad([P(x0, y1, z), P(x1, y1, z), P(x1, y1, z1), P(x0, y1, z1)], shade(col, 0.55)); // +y face
      else quad([P(x0, y0, z), P(x1, y0, z), P(x1, y0, z1), P(x0, y0, z1)], shade(col, 0.55));
      quad([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], col);
    }
    function cone(x, y, z, r, h, col) {
      var base = [], n = 10, tip = P(x, y, z + h), i;
      for (i = 0; i < n; i++) { var a = i / n * Math.PI * 2; base.push(P(x + Math.cos(a) * r, y + Math.sin(a) * r, z)); }
      quad(base, shade(col, 0.6));
      for (i = 0; i < n; i++) {
        var a2 = (i + 0.5) / n * Math.PI * 2, lit = 0.65 + 0.35 * Math.max(0, Math.cos(a2 - angle - 2.2));
        quad([base[i], base[(i + 1) % n], tip], shade(col, lit));
      }
    }

    function draw() {
      var T = THEMES[theme];
      cx.clearRect(0, 0, W, H);
      var ox = -weeks / 2 + 0.5, oy = -3;
      box(0, 0, -0.35, weeks + 1.2, 8.2, 0.35, T.base); // the board
      var cells = days.map(function (d, i) { return { x: Math.floor(i / 7) + ox, y: (i % 7) + oy, n: d.count, lv: level(d.count) }; });
      var c = Math.cos(angle), s = Math.sin(angle);
      cells.sort(function (a, b) { return (a.x * s + a.y * c) - (b.x * s + b.y * c); }); // back to front
      cells.forEach(function (k) {
        var col = T.lv[k.lv];
        if (theme === 'garden') {
          box(k.x, k.y, 0, 0.92, 0.92, 0.06, k.lv ? '#2a5a33' : T.lv[0]);
          if (k.lv) { box(k.x, k.y, 0.06, 0.12, 0.12, 0.25, '#6b4a2b'); cone(k.x, k.y, 0.25, 0.22 + k.lv * 0.05, 0.4 + k.lv * 0.35, col); }
        } else if (theme === 'stacks') {
          box(k.x, k.y, 0, 0.9, 0.9, 0.05, T.lv[0]);
          for (var j = 0; j < Math.min(k.n, 12); j++) box(k.x, k.y, 0.05 + j * 0.22, 0.7 - j * 0.035, 0.6 - j * 0.03, 0.18, T.lv[Math.min(4, 1 + (j >> 1))]);
        } else {
          box(k.x, k.y, 0, 0.9, 0.9, 0.1 + k.lv * 0.16, col);
        }
      });
    }

    var drag = null;
    cv.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, a: angle, t: tilt }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function (e) {
      if (!drag) return;
      angle = drag.a + (e.clientX - drag.x) * 0.008;
      tilt = Math.max(0.25, Math.min(0.85, drag.t + (e.clientY - drag.y) * 0.003));
      draw();
    });
    cv.addEventListener('pointerup', function () { drag = null; });
    cv.addEventListener('pointercancel', function () { drag = null; });
    host.querySelector('.cw-reset').addEventListener('click', function () { angle = -0.62; tilt = 0.5; draw(); });
    new ResizeObserver(function () { size(); draw(); }).observe(cv);
    size(); paintTabs(); draw();
  };
})();
