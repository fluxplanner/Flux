/* ============================================================================
   FLUX STUDY HUB · Physics module (Pass 1)
   Bespoke native tools: projectile sim, SUVAT solver, Ohm's law, wave
   visualizer, formula sheet. Registers with window.fluxStudyHub.
   ========================================================================== */
(function () {
  'use strict';
  function boot() {
    const H = window.fluxStudyHub;
    if (!H || !H.register) { return setTimeout(boot, 60); }
    const { esc, readBox, sig } = H.helpers;

    function mkCanvas(body, h) {
      const wrap = document.createElement('div'); wrap.className = 'fsh-canvas-wrap';
      const c = document.createElement('canvas'); wrap.appendChild(c); body.appendChild(wrap);
      const ctx = c.getContext('2d');
      function size() { const w = wrap.clientWidth || 620; const dpr = Math.min(2, window.devicePixelRatio || 1); c.width = w * dpr; c.height = h * dpr; c.style.height = h + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { w, h }; }
      return { c, ctx, size, alive: () => document.body.contains(c) };
    }
    const slider = (id, label, min, max, val, step, unit) => `<div class="fsh-ws-group"><div class="fsh-label"><span>${label}</span><b id="${id}_v">${val}${unit || ''}</b></div><input id="${id}" class="fsh-range" type="range" min="${min}" max="${max}" step="${step || 1}" value="${val}"></div>`;
    const accent = () => { const r = document.getElementById('fshRoot'); return (r && getComputedStyle(r).getPropertyValue('--fsh-accent').trim()) || '#34d0ff'; };
    const $out = (id) => document.getElementById(id);
    function kv(s) { const o = {}; String(s).split(/[\s,]+/).forEach((t) => { const m = t.split('='); if (m.length === 2) o[m[0].trim()] = readBox(m[1]); }); return o; }

    // ── Projectile motion ──────────────────────────────────────────────────
    function renderProjectile(body) {
      body.innerHTML = `<div class="fsh-card" style="padding:20px"><h3 style="margin:0 0 4px;font-size:16px">Projectile motion</h3><p class="sub" style="color:var(--fsh-mut);font-size:12px;margin:0 0 14px">Launch angle &amp; speed → live trajectory, range, peak height and flight time.</p>
        <div id="pjCanvas"></div>
        <div class="fsh-sim-controls">${slider('pjAng', 'Angle', 5, 85, 45, 1, '°')}${slider('pjVel', 'Speed', 5, 60, 30, 1, ' m/s')}${slider('pjG', 'Gravity', 1, 25, 9.8, 0.1, ' m/s²')}</div>
        <div class="fsh-sim-readout"><div class="fsh-readout-pill">Range<b id="pjR">–</b></div><div class="fsh-readout-pill">Peak height<b id="pjH">–</b></div><div class="fsh-readout-pill">Flight time<b id="pjT">–</b></div></div></div>`;
      const cv = mkCanvas(document.getElementById('pjCanvas'), 280); let t0 = performance.now();
      const params = () => ({ ang: +document.getElementById('pjAng').value, v: +document.getElementById('pjVel').value, g: +document.getElementById('pjG').value });
      function draw(now) {
        if (!cv.alive()) return;
        const { w, h } = cv.size(), ctx = cv.ctx; const { ang, v, g } = params();
        const rad = ang * Math.PI / 180, T = 2 * v * Math.sin(rad) / g, R = v * v * Math.sin(2 * rad) / g, Hm = v * v * Math.sin(rad) * Math.sin(rad) / (2 * g);
        document.getElementById('pjAng_v').textContent = ang + '°'; document.getElementById('pjVel_v').textContent = v + ' m/s'; document.getElementById('pjG_v').textContent = g + ' m/s²';
        document.getElementById('pjR').textContent = R.toFixed(1) + ' m'; document.getElementById('pjH').textContent = Hm.toFixed(1) + ' m'; document.getElementById('pjT').textContent = T.toFixed(2) + ' s';
        const pad = 34, s = Math.min((w - pad * 2) / Math.max(R, 1), (h - pad * 2) / Math.max(Hm, 1));
        const X = (x) => pad + x * s, Y = (y) => h - pad - y * s; const acc = accent();
        ctx.clearRect(0, 0, w, h); ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad, h - pad); ctx.lineTo(w - pad, h - pad); ctx.stroke();
        ctx.strokeStyle = acc; ctx.lineWidth = 2.5; ctx.beginPath();
        for (let x = 0; x <= R; x += R / 120) { const y = x * Math.tan(rad) - g * x * x / (2 * v * v * Math.cos(rad) * Math.cos(rad)); x === 0 ? ctx.moveTo(X(x), Y(y)) : ctx.lineTo(X(x), Y(Math.max(0, y))); }
        ctx.stroke();
        const tt = ((now - t0) / 1000) % (T * 1.25); if (tt <= T) { const x = v * Math.cos(rad) * tt, y = v * Math.sin(rad) * tt - 0.5 * g * tt * tt; ctx.fillStyle = '#fff'; ctx.shadowColor = acc; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(X(x), Y(Math.max(0, y)), 6, 0, 7); ctx.fill(); ctx.shadowBlur = 0; }
        requestAnimationFrame(draw);
      }
      body.addEventListener('input', (e) => { if (/^pj/.test(e.target.id)) t0 = performance.now(); });
      requestAnimationFrame(draw);
    }

    // ── SUVAT solver ───────────────────────────────────────────────────────
    const near = (a, b) => Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b)) + 1e-9;
    /* Any two values that settle a problem are worked through; anything else the
       student typed has to agree with the answer, not be written over by it. */
    function solveFrom(o, names, ways, tooFew) {
      const given = names.filter((x) => o[x] != null && !isNaN(o[x])); if (given.length < ways[0][0].length) throw new Error(tooFew);
      let why = null;
      for (const [set, work] of ways) {
        if (!set.split('').every((x) => given.includes(x))) continue;
        let found; try { found = work(o); } catch (e) { why = why || e; continue; }
        const fits = found.filter((r) => given.every((x) => near(r[x], o[x])));
        if (fits.length) return fits.map((r) => { const out = {}; names.forEach((x) => { out[x] = given.includes(x) ? o[x] : sig(r[x]); }); return out; });
        const off = given.find((x) => !near(found[0][x], o[x]));
        throw new Error(`Those values do not fit together: from ${set.split('').join(', ')}, ${off} comes out as ${sig(found[0][off])}, not ${o[off]}.`);
      }
      throw why;
    }
    const fail = (m) => { throw new Error(m); };
    const later = (t) => (t > 0 ? t : fail('Time has to be more than zero for these values.'));
    /* Both square roots are real motions: thrown up at 20 m/s, a ball is 10 m
       up twice. Keep the ones that happen after the start, soonest first. */
    const roots = (o, sq, build) => {
      if (Math.abs(sq) < 1e-12 * Math.abs(2 * o.a * o.s)) sq = 0; // rounding: it only just gets there
      if (sq < 0) fail('No motion fits: with that acceleration it never gets that far.');
      const r = Math.sqrt(sq), all = (r ? [r, -r] : [0]).map(build).filter((x) => x.t > 0 || (x.t === 0 && !o.s)).sort((x, y) => x.t - y.t);
      if (!all.length) fail('No motion fits: it would have to happen before the start (a negative time).');
      return all.length > 1 ? all.filter((x) => x.t > 0) : all;
    };
    const steady = (u, s, r) => (u ? (s / u > 0 ? [r(s / u)] : fail('No motion fits: it is moving the other way.')) : fail(s ? 'No motion fits: it is not moving.' : 'It is not moving, so any time fits.'));
    const SUVAT = [
      ['uva', ({ u, v, a }) => { if (!a) fail(u === v ? 'At a steady speed, give t or s as well.' : 'With no acceleration, u and v must be the same.'); const t = (v - u) / a; if (t < 0) fail('No motion fits: it would have to happen before the start (a negative time).'); return [{ u, v, a, t, s: (u + v) / 2 * t }]; }],
      ['uvt', ({ u, v, t }) => { later(t); return [{ u, v, a: (v - u) / t, t, s: (u + v) / 2 * t }]; }],
      ['uvs', ({ u, v, s }) => { const t = u + v ? 2 * s / (u + v) : s ? NaN : fail('Back at the start: give a or t as well.'); if (!(t > 0)) fail('No motion fits those speeds and that displacement.'); return [{ u, v, a: (v - u) / t, t, s }]; }],
      ['uat', ({ u, a, t }) => { if (t < 0) later(t); return [{ u, v: u + a * t, a, t, s: u * t + 0.5 * a * t * t }]; }],
      ['uas', (o) => { const { u, a, s } = o; return a ? roots(o, u * u + 2 * a * s, (v) => ({ u, v, a, t: (v - u) / a, s })) : steady(u, s, (t) => ({ u, v: u, a, t, s })); }],
      ['uts', ({ u, t, s }) => { later(t); const a = 2 * (s - u * t) / (t * t); return [{ u, v: u + a * t, a, t, s }]; }],
      ['vat', ({ v, a, t }) => { if (t < 0) later(t); return [{ u: v - a * t, v, a, t, s: v * t - 0.5 * a * t * t }]; }],
      ['vas', (o) => { const { v, a, s } = o; return a ? roots(o, v * v - 2 * a * s, (u) => ({ u, v, a, t: (v - u) / a, s })) : steady(v, s, (t) => ({ u: v, v, a, t, s })); }],
      ['vts', ({ v, t, s }) => { later(t); const a = 2 * (v * t - s) / (t * t); return [{ u: v - a * t, v, a, t, s }]; }],
      ['ats', ({ a, t, s }) => { later(t); const u = (s - 0.5 * a * t * t) / t; return [{ u, v: u + a * t, a, t, s }]; }],
    ];
    function suvatSolve(o) {
      const [r, other] = solveFrom(o, ['u', 'v', 'a', 't', 's'], SUVAT, 'Give 3 of u, v, a, t, s');
      if (other) r.also = `It also fits later, at t = ${other.t} s, with u = ${other.u} m/s and v = ${other.v} m/s.`;
      return r;
    }
    function renderSuvat(body) {
      const f = (id, l, u) => `<div class="fsh-ws-group"><div class="fsh-label"><span>${l}</span></div><input id="sv_${id}" class="fsh-input" placeholder="${u}"></div>`;
      body.innerHTML = `<div class="fsh-card" style="padding:20px"><h3 style="margin:0 0 4px;font-size:16px">Kinematics (SUVAT)</h3><p class="sub" style="color:var(--fsh-mut);font-size:12px;margin:0 0 14px">Enter any three; leave the rest blank to solve for them.</p>
        <div class="fsh-ws-controls">${f('u', 'u — initial velocity', 'm/s')}${f('v', 'v — final velocity', 'm/s')}${f('a', 'a — acceleration', 'm/s²')}${f('t', 't — time', 's')}${f('s', 's — displacement', 'm')}</div>
        <div style="margin-top:14px"><button type="button" class="fsh-btn" id="svGo">Solve</button></div><div class="fsh-out" id="svOut"></div></div>`;
      const get = (id) => readBox(document.getElementById('sv_' + id).value);
      document.getElementById('svGo').addEventListener('click', () => { const o = $out('svOut'); try { const r = suvatSolve({ u: get('u'), v: get('v'), a: get('a'), t: get('t'), s: get('s') }); o.innerHTML = `<div class="fsh-sim-readout"><div class="fsh-readout-pill">u<b>${r.u} m/s</b></div><div class="fsh-readout-pill">v<b>${r.v} m/s</b></div><div class="fsh-readout-pill">a<b>${r.a} m/s²</b></div><div class="fsh-readout-pill">t<b>${r.t} s</b></div><div class="fsh-readout-pill">s<b>${r.s} m</b></div></div>${r.also ? `<div class="fsh-note">${esc(r.also)}</div>` : ''}`; } catch (e) { o.innerHTML = `<span class="fsh-err">${esc(e.message)}</span>`; } });
    }

    // ── Ohm's law ──────────────────────────────────────────────────────────
    const over = (a, b, why) => (b ? a / b : fail(why));
    const noI = 'No current flows, so the resistance cannot be worked out.', noR = 'Resistance has to be more than zero here.', noV = 'With no voltage, give two of the others.';
    const OHM = [
      ['VI', ({ V, I }) => ({ V, I, R: over(V, I, noI), P: V * I })],
      ['VR', ({ V, R }) => ({ V, I: over(V, R, noR), R, P: over(V * V, R, noR) })],
      ['IR', ({ I, R }) => ({ V: I * R, I, R, P: I * I * R })],
      ['VP', ({ V, P }) => ({ V, I: over(P, V, noV), R: over(V * V, P, noI), P })],
      ['IP', ({ I, P }) => ({ V: over(P, I, noI), I, R: over(P, I * I, noI), P })],
      ['RP', ({ R, P }) => ({ V: Math.sqrt(P * R), I: Math.sqrt(over(P, R, noR)), R, P })],
    ].map(([set, work]) => [set, (o) => { const r = work(o); if (!(r.R >= 0)) fail('Those values would need a negative resistance.'); return [r]; }]);
    function ohms(o) { return solveFrom(o, ['V', 'I', 'R', 'P'], OHM, 'Give any two of V, I, R, P')[0]; }
    function renderOhms(body) {
      const f = (id, l) => `<div class="fsh-ws-group"><div class="fsh-label"><span>${l}</span></div><input id="oh_${id}" class="fsh-input"></div>`;
      body.innerHTML = `<div class="fsh-card" style="padding:20px"><h3 style="margin:0 0 4px;font-size:16px">Ohm's law &amp; power</h3><p class="sub" style="color:var(--fsh-mut);font-size:12px;margin:0 0 14px">V = IR, P = VI. Enter any two.</p>
        <div class="fsh-ws-controls">${f('V', 'V — voltage (V)')}${f('I', 'I — current (A)')}${f('R', 'R — resistance (Ω)')}${f('P', 'P — power (W)')}</div>
        <div style="margin-top:14px"><button type="button" class="fsh-btn" id="ohGo">Solve</button></div><div class="fsh-out" id="ohOut"></div></div>`;
      const get = (id) => readBox(document.getElementById('oh_' + id).value);
      document.getElementById('ohGo').addEventListener('click', () => { const o = $out('ohOut'); try { const r = ohms({ V: get('V'), I: get('I'), R: get('R'), P: get('P') }); o.innerHTML = `<div class="fsh-sim-readout"><div class="fsh-readout-pill">V<b>${r.V} V</b></div><div class="fsh-readout-pill">I<b>${r.I} A</b></div><div class="fsh-readout-pill">R<b>${r.R} Ω</b></div><div class="fsh-readout-pill">P<b>${r.P} W</b></div></div>`; } catch (e) { o.innerHTML = `<span class="fsh-err">${esc(e.message)}</span>`; } });
    }

    // ── Wave visualizer ────────────────────────────────────────────────────
    function renderWave(body) {
      body.innerHTML = `<div class="fsh-card" style="padding:20px"><h3 style="margin:0 0 4px;font-size:16px">〜 Wave visualizer</h3><p class="sub" style="color:var(--fsh-mut);font-size:12px;margin:0 0 14px">v = fλ. Adjust amplitude, frequency &amp; wavelength.</p>
        <div id="wvCanvas"></div><div class="fsh-sim-controls">${slider('wvA', 'Amplitude', 10, 90, 50, 1, '')}${slider('wvF', 'Frequency', 1, 8, 2, 0.1, ' Hz')}${slider('wvL', 'Wavelength', 60, 400, 180, 5, ' px')}</div>
        <div class="fsh-sim-readout"><div class="fsh-readout-pill">Wave speed<b id="wvV">–</b></div></div></div>`;
      const cv = mkCanvas(document.getElementById('wvCanvas'), 220); let t0 = performance.now();
      function draw(now) {
        if (!cv.alive()) return; const { w, h } = cv.size(), ctx = cv.ctx;
        const A = +document.getElementById('wvA').value, F = +document.getElementById('wvF').value, L = +document.getElementById('wvL').value;
        document.getElementById('wvA_v').textContent = A; document.getElementById('wvF_v').textContent = F + ' Hz'; document.getElementById('wvL_v').textContent = L + ' px';
        document.getElementById('wvV').textContent = (F * L).toFixed(0) + ' px/s';
        const acc = accent(); ctx.clearRect(0, 0, w, h); ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
        const ph = (now - t0) / 1000 * F * 2 * Math.PI; ctx.strokeStyle = acc; ctx.lineWidth = 2.5; ctx.beginPath();
        for (let x = 0; x <= w; x++) { const y = h / 2 - A * Math.sin((x / L) * 2 * Math.PI - ph); x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke();
        requestAnimationFrame(draw);
      }
      requestAnimationFrame(draw);
    }

    // Physics keeps a single formula sheet — the "Physics formulas" tab, which
    // comes from the classic toolbox (flux-toolbox-dp.js → 'formulas-sci').

    H.register('physics', [
      { id: 'projectile', name: 'Projectile', icon: '🎯', desc: 'projectile motion launch trajectory range height', render: renderProjectile, ai: { name: 'projectile', description: 'Projectile range/height/time. Arg: "angle=45 v=30 g=9.8".', params: { angle: 'deg', v: 'm/s', g: 'm/s2' }, run: (a) => { const o = typeof a === 'string' ? kv(a) : a; const ang = (o.angle || 45) * Math.PI / 180, v = o.v || 30, g = o.g || 9.8; return { range: +(v * v * Math.sin(2 * ang) / g).toFixed(2), peak: +((v * v * Math.sin(ang) * Math.sin(ang)) / (2 * g)).toFixed(2), time: +(2 * v * Math.sin(ang) / g).toFixed(2) }; } } },
      { id: 'suvat', name: 'Kinematics', icon: '📏', desc: 'suvat kinematics velocity acceleration', render: renderSuvat, ai: { name: 'suvat', description: 'Solve SUVAT. Arg: "u=0 a=9.8 t=3".', params: { u: '', v: '', a: '', t: '', s: '' }, run: (a) => suvatSolve(typeof a === 'string' ? kv(a) : a) } },
      { id: 'ohms', name: "Ohm's law", icon: '⚡', desc: 'ohms law voltage current resistance power circuit', render: renderOhms, ai: { name: 'ohmsLaw', description: "Ohm's law. Arg: \"V=12 R=4\".", params: { V: '', I: '', R: '', P: '' }, run: (a) => ohms(typeof a === 'string' ? kv(a) : a) } },
      { id: 'wave', name: 'Waves', icon: '〜', desc: 'wave amplitude frequency wavelength', render: renderWave },
    ]);
  }
  boot();
})();
