/*
 * Radial orbital timeline — vanilla port of the 21st.dev "RadialOrbitalTimeline".
 * Nodes circle a core; click one to stop the orbit, light up its related nodes and open its card.
 *
 * RadialOrbitalTimeline(host, { items:[{id,title,date,content,category,relatedIds,status,energy}], radius })
 */
(function () {
  'use strict';
  var STATUS = { completed: '#34d399', 'in-progress': '#fbbf24', pending: '#71717a' };
  var LABEL = { completed: 'Done', 'in-progress': 'Now', pending: 'Next' };

  window.RadialOrbitalTimeline = function (host, o) {
    var items = o.items, radius = o.radius || 150, selected = null, angle = 0;
    var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var ringH = Math.round(radius * 2 * 0.78) + 90; // squashed orbit plus room for the labels
    host.style.cssText += ';position:relative;height:' + (ringH + 170) + 'px';
    var st = document.createElement('style');
    st.textContent = '@keyframes rotPulse{50%{transform:translate(-50%,-50%) scale(1.08);box-shadow:0 0 80px #5865F2aa}}' +
      '.rot-core{position:absolute;left:50%;top:' + ringH / 2 + 'px;width:64px;height:64px;border-radius:50%;transform:translate(-50%,-50%);' +
      'background:radial-gradient(circle at 35% 30%,#7b8cff,#5865F2 45%,#1c1f4a);box-shadow:0 0 50px #5865F288;animation:rotPulse 3s ease-in-out infinite}' +
      '.rot-path{position:absolute;left:50%;top:' + ringH / 2 + 'px;width:' + radius * 2 + 'px;height:' + radius * 2 * 0.78 + 'px;transform:translate(-50%,-50%);' +
      'border-radius:50%;border:1px dashed rgba(255,255,255,.14)}' +
      '.rot-node{all:unset;position:absolute;left:50%;top:' + ringH / 2 + 'px;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:#18181b;' +
      'display:flex;align-items:center;justify-content:center;cursor:pointer;transition:box-shadow .3s,background .3s;font:600 12px InterV,system-ui,sans-serif;color:#fff}' +
      '.rot-node:focus-visible{outline:2px solid #fff;outline-offset:3px}' +
      '.rot-name{position:absolute;top:50px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:12px;color:#8b949e;font-weight:500;pointer-events:none}' +
      '.rot-card{position:absolute;bottom:0;left:50%;width:min(320px,88vw);border-radius:14px;border:1px solid #333;background:rgba(17,17,20,.96);padding:14px 16px;' +
      'opacity:0;transform:translate(-50%,10px);transition:opacity .3s,transform .3s;pointer-events:none;color:#e6edf3}' +
      '.rot-card.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}' +
      '.rot-hint{position:absolute;bottom:60px;left:0;right:0;text-align:center;color:#6e7681;font-size:13px;transition:opacity .3s}';
    document.head.appendChild(st);
    host.innerHTML = '<div class="rot-path"></div><div class="rot-core"></div><div class="rot-hint">Tap a step</div>';
    var hint = host.querySelector('.rot-hint');

    var nodes = items.map(function (it) {
      var b = document.createElement('button');
      b.className = 'rot-node';
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', it.title + ', ' + it.date);
      b.style.border = '1px solid ' + STATUS[it.status];
      b.innerHTML = it.id + '<span class="rot-name">' + it.title + '</span>';
      b.addEventListener('click', function (e) { e.stopPropagation(); pick(it); });
      host.appendChild(b);
      return b;
    });
    var card = document.createElement('div');
    card.className = 'rot-card';
    card.setAttribute('aria-live', 'polite');
    host.appendChild(card);
    host.addEventListener('click', function () { if (selected !== null) pick(null); });

    function pick(it) {
      selected = it && selected !== it.id ? it.id : null;
      var cur = items.filter(function (x) { return x.id === selected; })[0];
      nodes.forEach(function (n, i) {
        var x = items[i], on = x.id === selected, rel = cur && cur.relatedIds.indexOf(x.id) >= 0;
        n.setAttribute('aria-pressed', on);
        n.style.background = on ? STATUS[x.status] : rel ? '#2a2a31' : '#18181b';
        n.style.color = on ? '#000' : '#fff';
      });
      if (cur) {
        card.innerHTML =
          '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px"><b style="font-size:15px">' + cur.title + '</b>' +
          '<span style="font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:' + STATUS[cur.status] + '">' + LABEL[cur.status] + ' · ' + cur.category + '</span></div>' +
          '<div style="font-size:11px;color:#71717a;margin-top:2px">' + cur.date + '</div>' +
          '<p style="font-size:13px;line-height:1.5;color:#c9d1d9;margin-top:8px">' + cur.content + '</p>' +
          '<div style="margin-top:12px;height:4px;border-radius:4px;background:#27272a;overflow:hidden"><div style="height:100%;width:' + cur.energy + '%;background:' + STATUS[cur.status] + '"></div></div>';
      }
      card.classList.toggle('on', !!cur);
      hint.style.opacity = cur ? 0 : 1;
      place();
    }
    function place() {
      nodes.forEach(function (n, i) {
        var a = (i / items.length) * Math.PI * 2 - Math.PI / 2 + angle, x = Math.cos(a) * radius, y = Math.sin(a) * radius * 0.78;
        var on = items[i].id === selected, depth = (Math.sin(a) + 1) / 2; // 1 = front of the orbit
        n.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + (on ? 1.25 : 0.85 + depth * 0.25) + ')';
        n.style.zIndex = on ? 20 : Math.round(depth * 10);
        n.style.opacity = on || selected === null ? 0.55 + depth * 0.45 : 0.4;
        n.style.boxShadow = '0 0 ' + (on ? 28 : 12) + 'px ' + STATUS[items[i].status] + '66';
      });
    }
    var visible = false;
    new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(host);
    (function spin() {
      if (visible && selected === null && !reduce) { angle += 0.0025; place(); }
      requestAnimationFrame(spin);
    })();
    place();
  };
})();
