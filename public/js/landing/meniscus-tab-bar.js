/*
 * Meniscus liquid tab bar — vanilla port of the 21st.dev "MeniscusTabBar".
 * A bead rides a spring along the bar; the line under it dips like a liquid surface and you can drag it.
 *
 * MeniscusTabBar(host, { items:[{label, icon}], value, onChange(i), theme:'dark'|'light', stiffness, liquid, height })
 * icon is SVG inner markup for a 24×24 stroked icon. Returns { set(i) } to move it from outside.
 */
(function () {
  'use strict';
  var THEMES = {
    light: { surface: '#f4f4f5', ink: '#18181b', muted: '#71717a', bead: '#ffffff', shadow: '0 1px 2px rgba(0,0,0,.18)', rim: 'rgba(0,0,0,.06)' },
    dark: { surface: 'rgba(28,28,31,.82)', ink: '#fafafa', muted: '#8a8a93', bead: '#3a3a42', shadow: '0 1px 2px rgba(0,0,0,.6)', rim: 'rgba(255,255,255,.12)' }
  };
  var R = 17, DIP = 9, INSET = 34, NS = 'http://www.w3.org/2000/svg';

  window.MeniscusTabBar = function (host, o) {
    o = o || {};
    var items = o.items, t = THEMES[o.theme || 'light'], k = o.stiffness || 140, dip = DIP * (o.liquid == null ? 1 : o.liquid);
    var h = o.height || 78, active = o.value || 0, dragging = false;
    var damp = 2 * Math.sqrt(k) * 0.9, pos = INSET, vel = 0, target = INSET, width = 0;

    host.setAttribute('role', 'tablist');
    host.setAttribute('aria-label', o.ariaLabel || 'Sections');
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.style.cssText += ';user-select:none;-webkit-user-select:none;border-radius:26px;height:' + h + 'px;background:' + t.surface +
      ';box-shadow:' + t.shadow + ';backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)';

    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible';
    var rim = document.createElementNS(NS, 'path'), line = document.createElementNS(NS, 'path');
    [rim, line].forEach(function (p) { p.setAttribute('fill', 'none'); p.setAttribute('stroke', t.rim); p.setAttribute('stroke-width', '1'); svg.appendChild(p); });
    host.appendChild(svg);

    var bead = document.createElement('div');
    bead.setAttribute('aria-hidden', 'true');
    bead.style.cssText = 'position:absolute;left:0;width:' + R * 2 + 'px;height:' + R * 2 + 'px;top:' + (h / 2 - R + dip * 0.4) +
      'px;border-radius:50%;background:' + t.bead + ';box-shadow:' + t.shadow + ';cursor:grab;touch-action:none;z-index:1';
    host.appendChild(bead);

    var row = document.createElement('div');
    row.style.cssText = 'position:relative;z-index:2;display:flex;align-items:center;height:100%;padding-inline:' + INSET + 'px;pointer-events:none';
    var btns = items.map(function (it, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', it.label);
      b.style.cssText = 'all:unset;pointer-events:auto;cursor:pointer;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;transition:color .2s';
      b.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
        it.icon + '</svg><span style="font-size:10px;font-weight:500;letter-spacing:.04em">' + it.label + '</span>';
      b.addEventListener('click', function () { select(i); });
      row.appendChild(b);
      return b;
    });
    host.appendChild(row);

    function slot() { return Math.max(width - INSET * 2, 1) / Math.max(items.length - 1, 1); }
    function toX(i) { return INSET + i * slot(); }
    function paint() {
      btns.forEach(function (b, i) {
        var on = i === active;
        b.style.color = on ? t.ink : t.muted;
        b.setAttribute('aria-selected', on);
        b.tabIndex = on ? 0 : -1;
        b.querySelector('svg').setAttribute('stroke-width', on ? 2.2 : 1.8);
      });
    }
    function select(i, quiet) {
      i = Math.max(0, Math.min(items.length - 1, i));
      active = i; paint();
      if (!dragging) target = toX(i);
      if (!quiet && o.onChange) o.onChange(i);
    }
    host.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        select(active + (e.key === 'ArrowRight' ? 1 : -1));
        btns[active].focus();
      }
    });

    bead.addEventListener('pointerdown', function (e) { bead.setPointerCapture(e.pointerId); dragging = true; bead.style.cursor = 'grabbing'; });
    bead.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var r = host.getBoundingClientRect();
      pos = target = Math.max(INSET, Math.min(r.width - INSET, e.clientX - r.left)); vel = 0;
    });
    function up() { if (!dragging) return; dragging = false; bead.style.cursor = 'grab'; select(Math.round((target - INSET) / slot())); }
    bead.addEventListener('pointerup', up); bead.addEventListener('pointercancel', up);

    function resize() {
      width = host.clientWidth;
      rim.setAttribute('d', 'M' + R + ' 0 H' + (width - R) + ' A' + R + ' ' + R + ' 0 0 1 ' + width + ' ' + R + ' V' + (h - R) + ' A' + R + ' ' + R + ' 0 0 1 ' +
        (width - R) + ' ' + h + ' H' + R + ' A' + R + ' ' + R + ' 0 0 1 0 ' + (h - R) + ' V' + R + ' A' + R + ' ' + R + ' 0 0 1 ' + R + ' 0 Z');
      if (!dragging) target = toX(active);
      still = 0;
    }
    var still = 0;
    new ResizeObserver(resize).observe(host);
    resize(); pos = target; paint();

    // The meniscus follows the live bead, so the dip slides and wobbles with the spring.
    (function tick() {
      var dt = 1 / 60, a = -k * (pos - target) - damp * vel;
      vel += a * dt; pos += vel * dt;
      if (Math.abs(vel) < 0.01 && Math.abs(pos - target) < 0.05) still++; else still = 0;
      if (still < 3) {
        bead.style.transform = 'translateX(' + (pos - R) + 'px)';
        var y = h / 2, d = dip * (1 + Math.min(Math.abs(vel) / 900, 0.6));
        line.setAttribute('d', 'M0 ' + y + ' H' + (pos - R - 10) + ' Q' + (pos - R) + ' ' + (y + d) + ' ' + pos + ' ' + (y + d) +
          ' Q' + (pos + R) + ' ' + (y + d) + ' ' + (pos + R + 10) + ' ' + y + ' H' + width);
      }
      requestAnimationFrame(tick);
    })();

    return { set: function (i) { if (i !== active) select(i, true); } };
  };
})();
