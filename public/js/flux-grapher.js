/* ============================================================================
   FLUX GRAPHER  ·  flux-grapher.js
   One graphing engine, two presets.

     functions     Desmos-style. Type y = …, x = …, or (2, 3). Letters like a
                   and k become sliders. Select a curve to see its zeros,
                   maximums, minimums, y-intercept and where it crosses the
                   other curves. Square grid, axes through the origin.
     data          Everything above, plus tables. A table has as many value
                   columns as you like, and uncertainty columns that belong to
                   one of them; pick which column is x and which is y, choose a
                   fit, and the gradient comes back with its uncertainty. Title
                   and axis names, a framed plot, IB max/min gradient lines.

   Both: drag to pan, scroll or pinch to zoom, and an exact window (axis
   ranges) you can type in. The plot takes the whole stage; the list of
   equations and tables is a rail beside it that folds away.

   SURFACES
   --------
     create(host, { mode, surface: 'standalone' })  grapher.html. Nothing is
         written down unless the reader presses Save — the page is free and
         asks for nothing.
     mount(host, { mode: 'simple' })                Study tools → Grapher in the
         planner. Both presets behind a switch, with the working copy kept the
         way every other study tool keeps its state.

   The fitting maths lives in flux-lab-fit.js and the expression parser in
   flux-expr.js, both unit-tested. Saving lives in flux-grapher-cloud.js. This
   file is the document, the drawing and the interaction.
   ========================================================================== */
(function () {
  'use strict';

  /* Photo scans and opening CSV/Excel files are switched off for now
     (Azfer, 2026-09-29): no Import button, no "Long table?" offer under an
     empty table, no scan/open entries in a table's menu, and a pasted
     screenshot or dropped file does nothing. Typing and pasting text from a
     spreadsheet still work. flux-grapher-import.js stays loaded and tested,
     so turning this back to true restores all of it; e2e/grapher-import
     sets window.__fluxGrapherImport to keep those tests running meanwhile. */
  const IMPORT_ON = false;
  function importer() {
    return IMPORT_ON || window.__fluxGrapherImport === true ? window.FluxGrapherImport || null : null;
  }

  const PALETTE = ['#00c2ff', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#fb923c', '#f87171', '#22d3ee'];
  const WORK_KEYS = { data: 'flux_lab_graph', functions: 'flux_grapher_fns' };
  const MODE_KEY = 'flux_grapher_mode';
  const HANDOFF_KEY = 'flux_grapher_handoff';
  const IMG_BG_KEY = 'flux_grapher_img_bg';     // background of a saved image: white | planner | black
  const PRINT_KEY = 'flux_grapher_print_mono';  // true once someone says their printer is black and white
  const KB_KEY = 'flux_grapher_keypad';

  /* ── The on-screen maths keypad ──────────────────────────────────────
     Desmos's keypad, more or less: numbers and operators on one page,
     functions on another, letters on a third. A key inserts text at the
     cursor of the equation being edited; "|" in an insert marks where the
     cursor lands, so "sin(|)" leaves it between the brackets. */
  const KNOWN_FNS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'ln', 'log', 'log2', 'sqrt', 'cbrt',
    'abs', 'exp', 'sign', 'floor', 'ceil', 'round', 'min', 'max', 'atan2', 'pow'];
  const KEYPADS = {
    main: [
      [['x', 'x', 'var'], ['y', 'y', 'var'], ['a²', '^2'], ['aᵇ', '^'], 0, ['7'], ['8'], ['9'], ['÷', '/'], 0, ['←', '@left'], ['→', '@right']],
      [['(', '('], [')', ')'], ['[ ]', '[|]'], ['~', ' ~ '], 0, ['4'], ['5'], ['6'], ['×', '*'], 0, ['⌫', '@back', 'wide']],
      [['|a|', 'abs(|)'], [',', ','], ['≤', '<='], ['≥', '>='], 0, ['1'], ['2'], ['3'], ['−', '-'], 0, ['ƒ(x)', '@fn', 'wide']],
      [['√', 'sqrt(|)'], ['π', 'pi'], ['e', 'e'], ['abc', '@abc'], 0, ['0'], ['.', '.'], ['=', '='], ['+', '+'], 0, ['↵', '@enter', 'wide go']],
    ],
    fn: [
      [['sin', 'sin(|)'], ['cos', 'cos(|)'], ['tan', 'tan(|)'], ['ln', 'ln(|)'], 0, ['sin⁻¹', 'asin(|)'], ['cos⁻¹', 'acos(|)'], ['tan⁻¹', 'atan(|)'], ['log', 'log(|)'], 0, ['←', '@left'], ['→', '@right']],
      [['eˣ', 'e^(|)'], ['10ˣ', '10^(|)'], ['∛', 'cbrt(|)'], ['xⁿ', 'x^'], 0, ['sinh', 'sinh(|)'], ['cosh', 'cosh(|)'], ['tanh', 'tanh(|)'], ['exp', 'exp(|)'], 0, ['⌫', '@back', 'wide']],
      [['floor', 'floor(|)'], ['ceil', 'ceil(|)'], ['round', 'round(|)'], ['sign', 'sign(|)'], 0, ['min', 'min(|)'], ['max', 'max(|)'], ['mod', '%'], ['{ }', ' {|}'], 0, ['123', '@main', 'wide']],
      [['x', 'x', 'var'], ['(', '('], [')', ')'], ['^', '^'], 0, ['<', '<'], ['>', '>'], [',', ','], ['=', '='], 0, ['↵', '@enter', 'wide go']],
    ],
    abc: [
      'qwertyuiop'.split('').map((c) => [c, c, 'var']),
      'asdfghjkl'.split('').map((c) => [c, c, 'var']).concat([0, ['⌫', '@back']]),
      'zxcvbnm'.split('').map((c) => [c, c, 'var']).concat([['_', '_'], 0, ['123', '@main']]),
      [['π', 'pi'], ['θ', 'θ'], ['α', 'α'], ['β', 'β'], 0, ['space', ' ', 'wide'], 0, ['←', '@left'], ['→', '@right'], ['↵', '@enter', 'go']],
    ],
  };
  const HEX = /^#[0-9a-f]{6}$/i;
  const STEEP = '#f59e0b';
  const SHALLOW = '#a78bfa';

  /* ── Small helpers ──────────────────────────────────────────────────── */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function svgIcon(body, size) {
    const s = size || 16;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor"'
      + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  const ICON = {
    plus: svgIcon('<path d="M12 5v14M5 12h14"/>'),
    minus: svgIcon('<path d="M5 12h14"/>'),
    x: svgIcon('<path d="M18 6 6 18M6 6l12 12"/>', 14),
    home: svgIcon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    window: svgIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5"/>'),
    rail: svgIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
    more: svgIcon('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'),
    chev: svgIcon('<path d="m7 10 5 5 5-5"/>', 12),
    play: svgIcon('<path d="M7 5v14l11-7z" fill="currentColor"/>', 12),
    pause: svgIcon('<path d="M8 5v14M16 5v14"/>', 12),
    copy: svgIcon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>', 14),
    fn: '<span class="flg-glyph" aria-hidden="true"><i>ƒ</i>x</span>',
    table: svgIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 4v16"/>'),
    eye: svgIcon('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 14),
    eyeOff: svgIcon('<path d="M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.1 4M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/>', 14),
    image: svgIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>'),
    print: svgIcon('<path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8" rx="1"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>'),
    cloud: svgIcon('<path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.3 12 3.5 3.5 0 0 0 6.5 19z"/><path d="M12 12v6M9.5 14.5 12 12l2.5 2.5"/>'),
    folder: svgIcon('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    expand: svgIcon('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
    undo: svgIcon('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>', 15),
    keyboard: svgIcon('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 15.5h6"/>', 17),
    redo: svgIcon('<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>', 15),
    trash: svgIcon('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>', 15),
    upload: svgIcon('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'),
    camera: svgIcon('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>', 15),
    file: svgIcon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>', 15),
    clip: svgIcon('<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>', 15),
  };

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function imgBg() { const v = readJSON(IMG_BG_KEY, 'white'); return INKS[v] ? v : 'white'; }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  /** What this device holds for one half's working copy, exactly as stored. */
  function storedText(kind) {
    try { return localStorage.getItem(WORK_KEYS[kind]) + '\n' + localStorage.getItem(WORK_KEYS[kind] + '_cloud'); } catch (e) { return ''; }
  }

  function str(v, max) {
    if (v == null) return '';
    return String(v).slice(0, max || 200);
  }
  function finite(v, d) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : d;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /** A table cell as a number. Blank is "no reading", never zero. */
  function num(s) {
    if (typeof s === 'number') return s;
    const t = String(s == null ? '' : s).trim().replace(/^−/, '-');
    if (!t) return NaN;
    const n = Number(t);
    if (!Number.isNaN(n)) return n;
    /* A reading as it is written in a lab book — 4,5 or 3.2 × 10⁻³, or
       2.35 ± 0.05 (the value; the ± belongs in a ± column) — read with the
       importer's rules, so a typed cell and an imported one agree. */
    const I = window.FluxGrapherImport;
    if (!I || !I.cleanNumber) return NaN;
    const pm = I.splitPM(t);
    return Number(pm ? pm[0] : I.cleanNumber(t));
  }

  /** True for text in a data cell that is not a reading. A ± cell may also be a percentage. */
  function badCell(v, col) {
    let t = String(v == null ? '' : v).trim();
    if (col && col.role === 'unc') t = t.replace(/^±\s*/, '').replace(/\s*%$/, '');
    return t !== '' && !Number.isFinite(num(t));
  }

  /** Readable, without pretending to precision the readings do not have. */
  function fmt(v) {
    if (!Number.isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(3);
    return String(Math.round(v * 1e6) / 1e6);
  }

  /* A value and its uncertainty have to agree on decimal places, the way they
     get written up: 9.81 ± 0.03, never 9.8134829 ± 0.03. */
  function fmtWithU(v, u) {
    if (!Number.isFinite(u) || u === 0) return fmt(v);
    const places = Math.max(0, Math.ceil(-Math.log10(Math.abs(u))) + 1);
    if (!Number.isFinite(places) || places > 12) return fmt(v) + ' ± ' + fmt(u);
    return v.toFixed(places) + ' ± ' + u.toFixed(places);
  }

  /** A coordinate on the plot: six significant figures, and a true zero. */
  function fmtCoord(v, span) {
    if (!Number.isFinite(v)) return '—';
    if (Math.abs(v) < Math.abs(span || 1) * 1e-9) return '0';
    const a = Math.abs(v);
    if (a >= 1e6 || a < 1e-4) return v.toExponential(3).replace(/\.?0+e/, 'e');
    return String(Number(v.toPrecision(6))).replace(/^-/, '−');
  }

  function niceStep(span, target) {
    const raw = span / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    /* Steps of 1, 2 or 5 times a power of ten. Anything else gives labels like
       0.037 and makes a graph look like a spreadsheet accident. */
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  }
  function tickValues(lo, hi, step) {
    const out = [];
    if (!(hi > lo) || !(step > 0)) return out;
    const a = Math.ceil(lo / step), b = Math.floor(hi / step);
    if (b - a > 500) return out;
    for (let k = a; k <= b; k++) out.push(k * step);
    return out;
  }
  function fmtTick(v, step) {
    if (Math.abs(v) < step * 1e-6) return '0';
    const a = Math.abs(v);
    if (a >= 1e6 || step < 1e-5) return v.toExponential(2).replace(/\.?0+e/, 'e').replace(/^-/, '−');
    const dp = clamp(-Math.floor(Math.log10(step) + 1e-9), 0, 10);
    return v.toFixed(dp).replace(/^-/, '−');
  }

  /* Units read like Desmos exponents, but upright: typing cm^3 gives cm³ and
     m s^-2 gives m s⁻² (Azfer, 2026-09-29). Unicode superscripts rather than
     markup, so the same text works in an <input>, an SVG axis title, a saved
     image and copied numbers. ^(-2) and ^{-2} work too, once closed. */
  const SUP_CHARS = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '−': '⁻', '+': '⁺' };
  const toSup = (e) => Array.from(e).map((c) => SUP_CHARS[c] || '').join('');
  function supUnit(s) {
    return String(s == null ? '' : s)
      .replace(/\^\s*(?:\(\s*([-−+]?\d+)\s*\)|\{\s*([-−+]?\d+)\s*\}|([-−+]?\d+))/g, (m, a, b, c) => toSup(a || b || c))
      // Digits typed straight after an exponent carry it on: ^1 then 2 is ¹².
      .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺])(\d+)/g, (m, a, d) => a + toSup(d));
  }
  /** Rewrite a unit field as it is typed, keeping the caret where it was. */
  function liveSupUnit(inp, e) {
    if (e && e.isComposing) return;
    const v = inp.value, next = supUnit(v);
    if (next === v) return;
    const caret = inp.selectionStart == null ? v.length : inp.selectionStart;
    const at = supUnit(v.slice(0, caret)).length;
    inp.value = next;
    try { inp.setSelectionRange(at, at); } catch (err) {}
  }

  function axisTitle(label, unit) {
    const l = String(label || '').trim(), u = supUnit(String(unit || '').trim());
    if (!l && !u) return '';
    return u ? (l ? l + ' / ' + u : u) : l;
  }

  function newId() { return 'i' + Math.random().toString(36).slice(2, 10); }

  function fitKinds() {
    const F = window.FluxLabFit;
    return F && F.KINDS ? F.KINDS : [];
  }

  /* Several fits can be on at once, so each after the first gets its own
     dash pattern — same colour as its table, never mistaken for another. */
  const DASHES = ['', '9 5', '3 4', '12 4 3 4', '2 3', '14 5', '6 3 1 3', '1 3', '16 4', '5 2', '8 2 2 2'];

  function normFits(it) {
    const ok = fitKinds().map((k) => k.id).concat(['custom', 'auto']);
    const list = Array.isArray(it.fits) ? it.fits : (it.fit && it.fit !== 'none' ? [it.fit] : []);
    return list.filter((f, i) => ok.indexOf(f) >= 0 && list.indexOf(f) === i).slice(0, 12);
  }
  function normManual(m) {
    if (!m || typeof m !== 'object') return null;
    const x1 = Number(m.x1), y1 = Number(m.y1), x2 = Number(m.x2), y2 = Number(m.y2);
    if (![x1, y1, x2, y2].every(Number.isFinite) || x1 === x2) return null;
    const out = { x1: x1, y1: y1, x2: x2, y2: y2 };
    if (HEX.test(m.colour || '')) out.colour = m.colour;
    return out;
  }
  /* Every line on a measurements graph can have its own colour: each fit
     ("fit:linear"), the steepest and shallowest lines ("mm:steep",
     "mm:shallow"), and each manual line (stored on the line itself, since
     its position in the list changes). Unset means the default. */
  const LINE_KEY = /^(fit:[a-zA-Z]{1,20}|mm:(steep|shallow))$/;
  function normLineColours(it) {
    const src = it.lineColours && typeof it.lineColours === 'object' ? it.lineColours : {};
    const out = {};
    Object.keys(src).slice(0, 40).forEach((k) => { if (LINE_KEY.test(k) && HEX.test(src[k] || '')) out[k] = src[k]; });
    return out;
  }
  function lineColour(t, key, fallback) {
    const c = t.lineColours && t.lineColours[key];
    return HEX.test(c || '') ? c : fallback;
  }
  function manualColour(t, mn) { return HEX.test((mn && mn.colour) || '') ? mn.colour : t.colour; }
  const MAX_MANUAL = 6;
  /* Several hand-drawn lines per table — the steepest and shallowest lines
     through the error bars are the usual pair. Older graphs saved one line
     as `manual`; it becomes the first of `manuals`. */
  function normManuals(it) {
    const list = Array.isArray(it.manuals) ? it.manuals : (it.manual ? [it.manual] : []);
    return list.map(normManual).filter(Boolean).slice(0, MAX_MANUAL);
  }

  /* ── The document ────────────────────────────────────────────────────
     Everything a graph is, and nothing about the screen showing it. This is
     what gets saved, so it is plain JSON and every load goes through
     normaliseDoc — a saved row or an old working copy is untrusted input. */

  function blankExpr(n, src) {
    return { id: newId(), type: 'expr', src: src || '', colour: PALETTE[n % PALETTE.length], hidden: false, dash: false };
  }
  function blankTable(n, kind) {
    /* In Functions the columns are x1, y1 — Desmos's names, and what a
       regression like y1 ~ m x1 + b refers to. */
    const fnMode = kind === 'functions';
    const cx = { id: newId(), name: fnMode ? 'x' + (n + 1) : 'x', unit: '', role: 'value' };
    const cy = { id: newId(), name: fnMode ? 'y' + (n + 1) : 'y', unit: '', role: 'value' };
    const rows = [];
    for (let i = 0; i < 6; i++) rows.push(['', '']);
    return {
      id: newId(), type: 'table', name: 'Data ' + (n + 1), colour: PALETTE[n % PALETTE.length],
      hidden: false, cols: [cx, cy], rows: rows, xCol: cx.id, yCol: cy.id,
      fits: fnMode ? [] : ['linear'], lineColours: {}, custom: null, manuals: [], minmax: false, weighted: false,
    };
  }
  function blankDoc(kind) {
    if (kind === 'functions') {
      return {
        v: 3, kind: 'functions', title: '', xLabel: '', xUnit: '', yLabel: '', yUnit: '',
        win: { auto: false, square: true, grid: true, xMin: -10, xMax: 10, yMin: -7, yMax: 7 },
        params: {}, items: [blankExpr(0, 'x^2')],
      };
    }
    return {
      v: 3, kind: 'data', title: '', xLabel: '', xUnit: '', yLabel: '', yUnit: '',
      win: { auto: true, square: false, grid: true, xMin: 0, xMax: 10, yMin: 0, yMax: 10 },
      params: {}, items: [blankTable(0)],
    };
  }

  /* The first grapher stored one table as { rows:[{x,y}], ux, uy, … } and the
     first function half as { exprs:[…], view }. Both still open. */
  function fromV1Data(o) {
    const F = window.FluxLabFit;
    const cx = { id: newId(), name: str(o.xLabel, 40) || 'x', unit: str(o.xUnit, 20), role: 'value' };
    const cy = { id: newId(), name: str(o.yLabel, 40) || 'y', unit: str(o.yUnit, 20), role: 'value' };
    const cols = [cx, cy];
    const ux = o.ux && o.ux.mode && o.ux.mode !== 'none' ? o.ux : null;
    const uy = o.uy && o.uy.mode && o.uy.mode !== 'none' ? o.uy : null;
    const cux = ux ? { id: newId(), name: '', unit: '', role: 'unc', of: cx.id } : null;
    const cuy = uy ? { id: newId(), name: '', unit: '', role: 'unc', of: cy.id } : null;
    if (cux) cols.push(cux);
    if (cuy) cols.push(cuy);
    const unc = (v, rule) => {
      const n = num(v);
      if (!Number.isFinite(n) || !F) return '';
      return String(Number(F.resolveUncertainty(n, rule).toPrecision(6)));
    };
    const rows = (o.rows || []).map((r) => {
      const row = [str(r && r.x, 40), str(r && r.y, 40)];
      if (cux) row.push(unc(r && r.x, ux));
      if (cuy) row.push(unc(r && r.y, uy));
      return row;
    });
    return {
      title: o.title, win: { auto: true },
      items: [{
        id: newId(), type: 'table', name: 'Data 1', colour: PALETTE[0], cols: cols, rows: rows,
        xCol: cx.id, yCol: cy.id, fit: o.fitKind || 'linear', minmax: !!o.showMinMax,
      }],
    };
  }
  function fromV1Fns(o) {
    const view = o.view || {};
    return {
      win: { square: true, xMin: view.xLo, xMax: view.xHi, yMin: -7, yMax: 7 },
      items: (o.exprs || []).map((e) => ({ type: 'expr', src: e && e.src, colour: e && e.colour })),
    };
  }

  function normTable(it, colour, n) {
    const cols = [];
    const seen = {};
    (Array.isArray(it.cols) ? it.cols : []).slice(0, 12).forEach((c) => {
      if (!c || typeof c !== 'object') return;
      let id = str(c.id, 24) || newId();
      if (seen[id]) id = newId();
      seen[id] = 1;
      const role = c.role === 'unc' || c.role === 'calc' ? c.role : 'value';
      const col = { id: id, name: str(c.name, 40), unit: str(c.unit, 20), role: role };
      if (role === 'unc') col.of = str(c.of, 24);
      if (role === 'calc') col.expr = str(c.expr, 200);
      cols.push(col);
    });
    if (!cols.some((c) => c.role === 'value')) return null;
    // Anything that can be plotted: typed-in columns and calculated ones.
    const values = cols.filter((c) => c.role !== 'unc');
    cols.forEach((c) => {
      if (c.role === 'unc' && !values.some((v) => v.id === c.of)) c.of = values[values.length - 1].id;
    });
    const rows = [];
    (Array.isArray(it.rows) ? it.rows : []).slice(0, 2000).forEach((r) => {
      const a = Array.isArray(r) ? r : [];
      rows.push(cols.map((_, i) => str(a[i], 40)));
    });
    if (!rows.length) rows.push(cols.map(() => ''));
    const has = (id) => values.some((v) => v.id === id);
    return {
      id: str(it.id, 24) || newId(), type: 'table', name: str(it.name, 60) || 'Data ' + (n + 1),
      colour: colour, hidden: !!it.hidden, cols: cols, rows: rows,
      xCol: has(it.xCol) ? it.xCol : values[0].id,
      yCol: has(it.yCol) ? it.yCol : (values[1] || values[0]).id,
      fits: normFits(it),
      lineColours: normLineColours(it),
      custom: it.custom && typeof it.custom === 'object' && str(it.custom.expr, 200).trim()
        ? { expr: str(it.custom.expr, 200) } : null,
      manuals: normManuals(it),
      minmax: !!it.minmax,
      // Fits weighted by each reading's error bars (1/σ²) instead of all alike.
      weighted: !!it.weighted,
    };
  }

  function normaliseDoc(raw, kind) {
    const k = kind === 'functions' ? 'functions' : 'data';
    const d = blankDoc(k);
    if (!raw || typeof raw !== 'object') return d;
    let src = raw;
    if (!Array.isArray(src.items)) {
      if (Array.isArray(src.rows)) src = fromV1Data(src);
      else if (Array.isArray(src.exprs)) src = fromV1Fns(src);
      else return d;
    }
    ['title', 'xLabel', 'xUnit', 'yLabel', 'yUnit'].forEach((f) => { d[f] = str(src[f], 120); });

    const w = src.win || {};
    d.win.auto = k === 'data' ? w.auto !== false : false;
    d.win.square = k === 'functions' ? w.square !== false : !!w.square;
    d.win.grid = w.grid !== false;
    const x0 = finite(w.xMin, d.win.xMin), x1 = finite(w.xMax, d.win.xMax);
    const y0 = finite(w.yMin, d.win.yMin), y1 = finite(w.yMax, d.win.yMax);
    if (x1 > x0) { d.win.xMin = x0; d.win.xMax = x1; }
    if (y1 > y0) { d.win.yMin = y0; d.win.yMax = y1; }

    if (src.params && typeof src.params === 'object') {
      Object.keys(src.params).slice(0, 26).forEach((p) => {
        if (!/^[a-zA-Zα-ωΑ-Ω]$/.test(p)) return;
        const q = src.params[p] || {};
        let lo = finite(q.min, -10), hi = finite(q.max, 10);
        if (!(hi > lo)) { lo = -10; hi = 10; }
        const step = finite(q.step, 0.1);
        d.params[p] = { v: finite(q.v, 1), min: lo, max: hi, step: step > 0 ? step : 0.1 };
      });
    }

    const items = [];
    const ids = {};
    (Array.isArray(src.items) ? src.items : []).slice(0, 40).forEach((it, n) => {
      if (!it || typeof it !== 'object') return;
      const colour = HEX.test(it.colour) ? it.colour : PALETTE[n % PALETTE.length];
      let out = null;
      if (it.type === 'expr') {
        out = { id: str(it.id, 24) || newId(), type: 'expr', src: str(it.src, 6000), colour: colour, hidden: !!it.hidden, dash: !!it.dash };
        // How the maths field last showed it (flux-mathfield.js). Only used while it still matches src.
        if (typeof it.tex === 'string' && it.tex && it.tex.length <= 8000) out.tex = it.tex;
        if (it.logMode) out.logMode = true;
        if (it.showResiduals) out.showResiduals = true;
      } else if (it.type === 'table') {
        out = normTable(it, colour, n);
      }
      if (!out) return;
      if (ids[out.id]) out.id = newId();
      ids[out.id] = 1;
      items.push(out);
    });
    if (items.length) d.items = items;
    return d;
  }

  /* ── Reading a table ─────────────────────────────────────────────────── */

  /** An uncertainty cell: a number, or a percentage of its reading ("2%"). */
  function uncOf(cell, reading) {
    const s = String(cell == null ? '' : cell).trim();
    if (!s) return 0;
    const pct = /^([0-9.eE+-]+)\s*%$/.exec(s);
    if (pct) {
      const p = Number(pct[1]);
      return Number.isFinite(p) ? Math.abs(reading * p / 100) : 0;
    }
    const n = num(s);
    return Number.isFinite(n) ? Math.abs(n) : 0;
  }

  /* A column name a formula can refer to: a word, no spaces. */
  const NAME_OK = /^[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω_]*$/;

  /**
   * Every row's numbers, with calculated columns filled in.
   *
   * A calculated column is a formula over the other columns by name — T^2
   * from a column called T, or L / T^2 — the way a pendulum or a spring gets
   * straightened into a line. Its uncertainty is carried through from the
   * columns it is made of, by the standard propagation rule
   *     u(f)² = Σ (∂f/∂xᵢ · u(xᵢ))²
   * with each partial derivative taken numerically. So T = 2.0 ± 0.1 gives
   * T² = 4.0 ± 0.4, and nobody has to remember to double the percentage.
   * A ± column pointed at a calculated column overrides the propagated value.
   *
   * Columns are worked out left to right, so a formula can use any typed
   * column and any calculated column to its left.
   */
  function computeTable(t) {
    const E = window.FluxExpr;
    const names = {};
    t.cols.forEach((c) => {
      if (c.role !== 'unc' && c.name && NAME_OK.test(c.name) && !names[c.name]) names[c.name] = c.id;
    });
    const scope = {};
    const calc = {};
    t.cols.forEach((c) => {
      if (c.role !== 'calc') return;
      if (!String(c.expr || '').trim()) { calc[c.id] = { empty: true }; return; }
      if (!E) { calc[c.id] = { error: 'The maths engine has not loaded.' }; return; }
      // '\u0001' as "the variable": in a formula, x means a column called x, never a free variable.
      calc[c.id] = E.tryCompile(c.expr, '\u0001', { names: names, scope: scope });
    });
    const uncIdx = {};
    t.cols.forEach((c, i) => { if (c.role === 'unc' && uncIdx[c.of] == null) uncIdx[c.of] = i; });

    const rows = t.rows.map((r) => {
      const v = {}, u = {};
      t.cols.forEach((c, i) => {
        if (c.role !== 'value') return;
        v[c.id] = num(r[i]);
        u[c.id] = uncIdx[c.id] != null ? uncOf(r[uncIdx[c.id]], v[c.id]) : 0;
      });
      t.cols.forEach((c) => {
        if (c.role !== 'calc') return;
        const k = calc[c.id];
        v[c.id] = NaN;
        u[c.id] = 0;
        if (!k || !k.fn) return;
        Object.keys(names).forEach((nm) => { scope[nm] = v[names[nm]]; });
        const val = k.fn(0);
        if (!Number.isFinite(val)) return;
        v[c.id] = val;
        let s2 = 0;
        (k.params || []).forEach((nm) => {
          const id = names[nm];
          const ui = u[id];
          if (!(ui > 0)) return;
          const xi = v[id];
          const h = Math.max(Math.abs(xi) * 1e-6, 1e-9);
          scope[nm] = xi + h;
          const up = k.fn(0);
          scope[nm] = xi - h;
          const dn = k.fn(0);
          scope[nm] = xi;
          const dfdx = (up - dn) / (2 * h);
          if (Number.isFinite(dfdx)) s2 += (dfdx * ui) * (dfdx * ui);
        });
        u[c.id] = Math.sqrt(s2);
        if (uncIdx[c.id] != null) u[c.id] = uncOf(r[uncIdx[c.id]], val);
      });
      return { v: v, u: u };
    });
    return { rows: rows, calc: calc, names: names };
  }

  /* tablePoints is called on every draw and every mouse move, so the last
     answer per table is kept until its columns or rows actually change. */
  const POINTS_CACHE = new WeakMap();

  /** Rows with numbers in both plotted columns, carrying their error bars. */
  function tablePoints(t) {
    const plottable = (id) => t.cols.some((c) => c.id === id && c.role !== 'unc');
    if (!plottable(t.xCol) || !plottable(t.yCol)) return [];
    const sig = JSON.stringify([t.cols, t.rows, t.xCol, t.yCol]);
    const hit = POINTS_CACHE.get(t);
    if (hit && hit.sig === sig) return hit.pts;
    const ct = computeTable(t);
    const out = [];
    ct.rows.forEach((row, ri) => {
      const x = row.v[t.xCol], y = row.v[t.yCol];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      out.push({ x: x, y: y, dx: row.u[t.xCol] || 0, dy: row.u[t.yCol] || 0, row: ri });
    });
    POINTS_CACHE.set(t, { sig: sig, pts: out });
    return out;
  }

  function calcText(v) { return Number.isFinite(v) ? String(Number(v.toPrecision(6))) : ''; }

  /* ── Reading an equation ─────────────────────────────────────────────
     y = f(x) is the common case; x = 3 draws a vertical line; (2, 5) or a
     list of them draws points. Unknown letters are sliders. */
  /**
   * Desmos-style limits: "x^2 {0 < x < 3}" draws only between 0 and 3.
   * Accepts <, >, ≤, ≥ (and <=, >=), chained or separated by commas; the
   * bounds may use sliders. Returns { test, params } or { error }.
   */
  function parseDomain(text, opts) {
    const E = window.FluxExpr;
    const lows = [], highs = [], params = [];
    const conds = String(text).split(/,|\band\b|&&/i).map((c) => c.trim()).filter(Boolean);
    if (!conds.length) return { error: 'Put a limit inside the braces, like {0 < x < 3}.' };
    for (let k = 0; k < conds.length; k++) {
      const parts = conds[k].split(/\s*(<=|>=|≤|≥|<|>)\s*/);
      if (parts.length < 3) return { error: 'A limit compares x with a number, like {x > 0}.' };
      let sawX = false;
      for (let j = 0; j + 2 < parts.length; j += 2) {
        const a = parts[j].trim(), op = parts[j + 1], b = parts[j + 2].trim();
        const aX = /^x$/i.test(a), bX = /^x$/i.test(b);
        if (aX === bX) return { error: 'Each limit needs x on exactly one side, like {0 < x < 3}.' };
        const other = E.tryCompile(aX ? b : a, '\u0001', opts);
        if (other.error) return { error: other.error };
        other.params.forEach((p) => { if (params.indexOf(p) < 0) params.push(p); });
        const less = op === '<' || op === '<=' || op === '≤';
        // "x < b" and "b > x" both put b above x.
        ((aX ? less : !less) ? highs : lows).push(other.fn);
        sawX = true;
      }
      if (!sawX) return { error: 'A limit needs x in it.' };
    }
    const test = (x) => lows.every((f) => x >= f(0)) && highs.every((f) => x <= f(0));
    return { test: test, params: params };
  }

  /**
   * Limits written in words or after a comma, the way a worksheet writes
   * them — "y = x^2 for 0 < x < 3", "y = √x, x ≥ 0" — moved into the { }
   * that parseDomain reads. Only a tail that compares x with something and
   * has no = of its own counts, so (1, 2) and a = 4 are left alone.
   */
  function bracedDomain(s) {
    if (/\}\s*$/.test(s)) return s;
    const m = /^(.*\S)\s+(?:for|when|where|if)\s+(.+)$/i.exec(s)
      || /^(.*\S)\s*,\s*([^,()[\]{}]+)$/.exec(s);
    if (!m) return s;
    const cond = m[2];
    if (!/\bx\b/i.test(cond) || !/[<>≤≥]/.test(cond) || /(^|[^<>!])=/.test(cond)) return s;
    return m[1] + ' {' + cond + '}';
  }

  const DEF_RE = /^\s*([a-zA-Zα-ωΑ-Ω])\s*=\s*(.+)$/;
  const FNDEF_RE = /^\s*([a-zA-Z][a-zA-Z0-9]*)\s*\(\s*([a-zA-Z])\s*\)\s*=\s*(.+)$/;
  const LITERAL_RE = /^[-−]?\s*(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
  /* x1 = [1, 2, 3] — a list, as in Desmos. Usable in regressions and in
     (x1, y1) points exactly like a table column. */
  const LISTDEF_RE = /^\s*([a-zA-Z][a-zA-Z0-9]*)\s*=\s*\[([^\[\]]*)\]\s*$/;
  const MAX_LIST = 1000;
  function parseListBody(body) {
    const parts = String(body).split(',').map((x) => x.trim());
    if (parts.length === 1 && !parts[0]) return { error: 'A list needs numbers, like [1, 2, 3].' };
    if (parts.length > MAX_LIST) return { error: 'A list can hold up to ' + MAX_LIST + ' numbers.' };
    const values = [];
    for (let i = 0; i < parts.length; i++) {
      const t = parts[i].replace(/−/g, '-').replace(/\s+/g, '');
      if (!LITERAL_RE.test(t)) return { error: '"' + parts[i] + '" is not a number — a list holds numbers, like [1, 2.5, −3].' };
      values.push(Number(t));
    }
    return { values: values };
  }

  function isBuiltin(name) {
    const E = window.FluxExpr;
    return !!(E && E.FNS && Object.prototype.hasOwnProperty.call(E.FNS, String(name).toLowerCase()));
  }

  /* ── Relations: x² + y² = 25, xy = 1, y > x² ──────────────────────────
     Desmos's implicit curves. Anything comparing two sides that use x and y
     is drawn as every point where it holds: the curve where the sides are
     equal, and for < or > the region, shaded. */
  const REL_OPS = ['<=', '>=', '≤', '≥', '<', '>', '='];
  /** The one comparison outside any brackets: { lhs, op, rhs }, { error }, or null. */
  function splitRelation(s) {
    const found = [];
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (depth === 0) {
        if ((c === '!' && s[i + 1] === '=') || c === '≠') return { error: '≠ cannot be drawn — use =, < or >.' };
        const op = REL_OPS.find((o) => s.startsWith(o, i));
        if (op) { found.push({ i: i, op: op }); i += op.length - 1; }
      }
    }
    if (!found.length) return null;
    if (found.length > 1) return { error: 'Use one =, < or > at a time, like x^2 + y^2 = 25.' };
    const f = found[0];
    return { lhs: s.slice(0, f.i).trim(), op: ({ '≤': '<=', '≥': '>=' })[f.op] || f.op, rhs: s.slice(f.i + f.op.length).trim() };
  }
  /** When F(x, y) = 0 is a straight function of y at every x (the slope in y
      never zero and never changing sign), y as a function of x; else null. */
  function solvedForY(F) {
    const xs = [-9.7, -6.1, -3.3, -1.2, -0.4, 0.3, 1.1, 2.6, 4.9, 8.3];
    let sign = 0, seen = 0;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], f0 = F(x, 0), f1 = F(x, 1), f3 = F(x, 3), fm = F(x, -2);
      if (![f0, f1, f3, fm].every(Number.isFinite)) continue;
      const k = f1 - f0, tol = 1e-7 * (1 + Math.abs(f0) + Math.abs(f3) + Math.abs(fm));
      if (Math.abs(f3 - f0 - 3 * k) > tol || Math.abs(fm - f0 + 2 * k) > tol) return null;
      const sk = k > 1e-12 ? 1 : k < -1e-12 ? -1 : 0;
      if (!sk || (sign && sk !== sign)) return null;
      sign = sk;
      seen++;
    }
    if (seen < 3) return null;
    return (x) => { const f0 = F(x, 0); return -f0 / (F(x, 1) - f0); };
  }
  /** Compile a relation to F(x, y) = left − right; it holds where F is 0, below 0 or above 0. */
  function parseImplicit(rel, opts, domain) {
    const E = window.FluxExpr;
    if (!rel.lhs || !rel.rhs) {
      return { error: rel.op === '=' ? 'Put something on both sides of =, like x^2 + y^2 = 25.' : 'Put something on both sides, like y > x^2.' };
    }
    const ref = { v: 0 };
    const o = Object.assign({}, opts, { var2: 'y', var2Ref: ref });
    const a = E.tryCompile(rel.lhs, 'x', o);
    if (a.error) return { error: a.error };
    const b = E.tryCompile(rel.rhs, 'x', o);
    if (b.error) return { error: b.error };
    if (!a.usesVar && !b.usesVar && !a.usesVar2 && !b.usesVar2) return { error: 'There is no x or y in this to draw.' };
    const params = a.params.slice();
    b.params.concat(domain ? domain.params : []).forEach((p) => { if (params.indexOf(p) < 0) params.push(p); });
    const fa = a.fn, fb = b.fn, inside = domain ? domain.test : null;
    const F = (x, y) => {
      if (inside && !inside(x)) return NaN;
      ref.v = y;
      return fa(x) - fb(x);
    };
    /* 2x + 3y = 6, y − 2 = 3(x − 1): a line written the way the textbook
       writes it. Solved for y it is an ordinary curve, so it gets intercepts,
       tracing and a table like y = … does, not just a drawn outline. Only
       with y on one side and no sliders: a slider could later make it
       curved, and the check here would not be run again. */
    if (rel.op === '=' && !params.length && a.usesVar2 !== b.usesVar2) {
      const fy = solvedForY(F);
      if (fy) return { kind: 'fn', fn: fy, params: params };
    }
    return { kind: 'implicit', op: rel.op, F: F, params: params };
  }

  /**
   * Read one row the way Desmos does. The kinds:
   *   fn          y = x², or f(x) = x² (which also defines f for other rows)
   *   vline       x = 3
   *   points      (2, 5) or a list of them
   *   def         a = 4 — a number every other row can use, with a slider
   *   value       2 + 3, or f(2): worked out and shown, not drawn
   *   regression  y1 ~ m x1 + b — fitted to a table's columns
   * ctx: { fns: user functions by name, columns: table columns by name }.
   */
  function parseExpr(src, scope, ctx) {
    const E = window.FluxExpr;
    const c = ctx || {};
    let s = String(src || '').trim();
    if (!s) return { kind: 'empty', params: [] };
    if (!E) return { error: 'The maths engine has not loaded.' };
    // |x|, sin x, √x, x², a real minus: read the way it was written.
    s = E.tidy(s).trim();
    const opts = { params: true, scope: scope, fns: c.fns };

    if (s.indexOf('~') >= 0) return parseRegression(s, c);

    const ld = LISTDEF_RE.exec(s);
    if (ld) {
      if (/^[xy]$/i.test(ld[1])) return { error: 'Call the list something other than x or y, like x1 or L.' };
      if (isBuiltin(ld[1])) return { error: ld[1] + ' is built in — call the list something else, like L1.' };
      const lv = parseListBody(ld[2]);
      if (lv.error) return { error: lv.error };
      return { kind: 'list', name: ld[1], values: lv.values, params: [] };
    }

    /* (x1, y1): the points of two lists or columns, as Desmos plots them. */
    const sp = /^\(\s*([a-zA-Z][a-zA-Z0-9]*)\s*,\s*([a-zA-Z][a-zA-Z0-9]*)\s*\)$/.exec(s);
    if (sp && seriesKnown(c, sp[1]) && seriesKnown(c, sp[2])) {
      return { kind: 'series', xName: sp[1], yName: sp[2], params: [] };
    }

    let domain = null;
    s = bracedDomain(s);
    const dm = /\{([^{}]*)\}\s*$/.exec(s);
    if (dm) {
      domain = parseDomain(dm[1], opts);
      if (domain.error) return { error: domain.error };
      s = s.slice(0, dm.index).trim();
      if (!s) return { kind: 'empty', params: [] };
    }
    const limit = (r, extra) => {
      const params = r.params.slice();
      if (domain) domain.params.forEach((p) => { if (params.indexOf(p) < 0) params.push(p); });
      const base = r.fn, inside = domain ? domain.test : null;
      return Object.assign({ kind: 'fn', fn: inside ? (x) => (inside(x) ? base(x) : NaN) : base, params: params }, extra || {});
    };

    if (s[0] === '(' && /^\(\s*[^()]+,[^()]+\)(\s*,?\s*\([^()]+,[^()]+\))*$/.test(s)) {
      const pts = [], params = [];
      const re = /\(([^(),]+),([^(),]+)\)/g;
      let m;
      while ((m = re.exec(s))) {
        const a = E.tryCompile(m[1], 'x', opts), b = E.tryCompile(m[2], 'x', opts);
        if (a.error) return { error: a.error };
        if (b.error) return { error: b.error };
        a.params.concat(b.params).forEach((p) => { if (params.indexOf(p) < 0) params.push(p); });
        pts.push({ fx: a.fn, fy: b.fn });
      }
      return { kind: 'points', pts: pts, params: params };
    }

    const vx = /^x\s*=\s*([^=<>≤≥]+)$/i.exec(s);
    if (vx) {
      // x = y² is a curve on its side; x = 3 is a vertical line.
      const r = E.tryCompile(vx[1], 'x', Object.assign({}, opts, { var2: 'y', var2Ref: { v: 0 } }));
      if (r.error) return { error: r.error };
      if (r.usesVar || r.usesVar2) return parseImplicit({ lhs: 'x', op: '=', rhs: vx[1] }, opts, domain);
      if (domain) return { error: 'Limits in { } work on y = … curves.' };
      return { kind: 'vline', fx: r.fn, params: r.params };
    }

    // f(x) = … : drawn, and callable by name from every other row.
    const fd = FNDEF_RE.exec(s);
    if (fd && !/^y$/i.test(fd[1])) {
      const name = fd[1], arg = fd[2];
      if (isBuiltin(name)) return { error: name + ' is built in already — call yours f, g or h.' };
      if (/^[xy]$/i.test(name)) return { error: 'Call the function something other than x or y, like f.' };
      const r = E.tryCompile(fd[3], arg, opts);
      if (r.error) return { error: r.error };
      return limit(r, { defFn: name });
    }

    // a = 4 : a number the other rows can use.
    const dd = DEF_RE.exec(s);
    if (dd && !/^[xy]$/i.test(dd[1]) && !domain) {
      const name = dd[1], rhs = dd[2].trim();
      const r = E.tryCompile(rhs, 'x', opts);
      if (r.error) return { error: r.error };
      if (r.usesVar) return { error: name + ' = … defines a number, so the right side cannot use x.' };
      if (r.params.indexOf(name) >= 0) return { error: name + ' cannot be defined using itself.' };
      return {
        kind: 'def', name: name, value: r.fn, params: r.params,
        literal: LITERAL_RE.test(rhs) ? Number(rhs.replace('−', '-').replace(/\s+/g, '')) : null,
      };
    }

    /* Every other comparison is a relation between x and y: x² + y² = 25,
       y > x², xy = 1. "y = …" stays a function of x unless its right side
       uses y as well. */
    const rel = splitRelation(s);
    if (rel && rel.error) return { error: rel.error };
    if (rel) {
      const plainY = rel.op === '=' && /^y$/i.test(rel.lhs) && (!rel.rhs
        || !E.tryCompile(rel.rhs, 'x', Object.assign({}, opts, { var2: 'y', var2Ref: { v: 0 } })).usesVar2);
      if (!plainY) return parseImplicit(rel, opts, domain);
    }

    const drawn = /^y\s*=/i.test(s);
    s = s.replace(/^y\s*=\s*/i, '');
    if (!s) return { kind: 'empty', params: [] };
    if (/[<>≤≥]/.test(s) || s.indexOf('=') >= 0) {
      return { error: 'Write y = … to draw a curve, or a single letter = … (like a = 4) to define a number.' };
    }
    const r = E.tryCompile(s, 'x', opts);
    // x² + y² on its own is a relation still being typed.
    if (r.error && !drawn && /y is what is being drawn/.test(r.error)) return { error: 'Finish it with = and a number, like x^2 + y^2 = 25.' };
    if (r.error) return { error: r.error };
    // No x and no "y =": a sum to work out, as Desmos does with "2 + 3".
    if (!r.usesVar && !drawn && !domain) return { kind: 'value', value: r.fn, params: r.params };
    return limit(r);
  }

  /**
   * y1 ~ m x1 + b — Desmos's regression: fit the letters on the right so the
   * formula matches a table's columns. Exactly one column may appear on the
   * right; it plays the part of x when the fitted curve is drawn.
   */
  /** "y1 = 1.99 x1 + 0.05": the formula with the fitted numbers written in.
      Only letters standing on their own are replaced, so sin, ln and x1 stay. */
  function fittedEquation(p, fit) {
    if (!p.rhs || !fit || !fit.values) return '';
    const val = {};
    fit.names.forEach((n, i) => { val[n] = fit.values[i]; });
    let bad = false;
    const out = p.rhs.replace(/[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω_]*/g, (w) => {
      if (w in val) return '(' + fmt(val[w]) + ')';
      if (/^Lq\d+$/.test(w)) return w === p.xName ? 'x' : w;
      if (w.length === 1 || w === p.xName || /^(sin|cos|tan|asin|acos|atan|ln|log|exp|sqrt|abs|pi|e)$/.test(w)) return w;
      bad = true;
      return w;
    });
    if (bad) return '';
    const NUM = '([0-9][0-9.]*(?:e[+-]?[0-9]+)?)';
    const tidy = out
      .replace(new RegExp('\\+\\s*\\(-' + NUM + '\\)', 'g'), '− $1')
      .replace(new RegExp('-\\s*\\(-' + NUM + '\\)', 'g'), '+ $1')
      .replace(new RegExp('\\(' + NUM + '\\)', 'g'), '$1')
      .replace(new RegExp('^\\s*\\(-' + NUM + '\\)'), '−$1')
      .replace(/\s+/g, ' ').trim();
    return (/^Lq\d+$/.test(p.yName) ? 'y' : p.yName) + ' = ' + tidy;
  }
  function seriesKnown(c, name) {
    return !!((c.columns && c.columns[name]) || (c.lists && c.lists[name]));
  }
  /* "ax1" is a times x1, the way Desmos reads it: a run of letters that ends
     in a column or list name is coefficients in front of that name ("sinx1"
     keeps its function). Without this, y1 ~ ax1^2 + bx1 + c — exactly what
     people type — was refused with "Use a column or list on the right". */
  function splitDataNames(src, isData) {
    const FNS = (window.FluxExpr && window.FluxExpr.FNS) || {};
    return src.replace(/[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω_]*/g, (w) => {
      if (isData(w)) return w;
      for (let i = 1; i < w.length; i++) {
        const head = w.slice(0, i), tail = w.slice(i);
        if (!isData(tail) || !/^[A-Za-zα-ωΑ-Ω]+$/.test(head)) continue;
        return (FNS[head.toLowerCase()] ? head : head.split('').join(' ')) + ' ' + tail;
      }
      return w;
    });
  }

  function parseRegression(s, c) {
    const E = window.FluxExpr;
    /* [2, 4, 6] ~ m[1, 2, 3] + b: a list written straight into the
       regression is given a private name and treated like any other list. */
    const inline = {};
    let bad = null, k = 0;
    s = s.replace(/\[([^\[\]]*)\]/g, (m, body) => {
      if (body.indexOf(',') < 0) return m;
      const lv = parseListBody(body);
      if (lv.error) { bad = bad || lv.error; return m; }
      const name = 'Lq' + (k++);
      inline[name] = lv.values;
      return ' ' + name + ' ';
    });
    if (bad) return { error: bad };
    const parts = s.split('~');
    if (parts.length !== 2) return { error: 'A regression has one ~, like y1 ~ m x1 + b.' };
    const cols = c.columns || {};
    const lists = c.lists || {};
    const known = (w) => !!(inline[w] || lists[w] || cols[w]);
    const lhs = parts[0].trim(), rhs = splitDataNames(parts[1].trim(), known);
    if (!lhs) return { error: 'Put a table column or a list before the ~, like y1 ~ m x1 + b.' };
    if (!known(lhs)) {
      const names = Object.keys(cols).concat(Object.keys(lists));
      return { error: names.length
        ? '"' + lhs + '" is not a column or a list. You have ' + names.slice(0, 6).join(', ') + '.'
        : 'A regression fits data — add a table with the table button, or lists like x1 = [1, 2, 3], then write y1 ~ m x1 + b.' };
    }
    if (!rhs) return { error: 'Put a formula after the ~, like m x1 + b.' };
    const words = rhs.match(/[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω_]*/g) || [];
    const used = words.filter((w, i) => words.indexOf(w) === i && known(w) && w !== lhs);
    if (used.length !== 1) {
      const hint = Object.keys(cols).concat(Object.keys(lists)).find((w) => w !== lhs) || 'x1';
      return { error: used.length ? 'Use one column or list on the right of the ~ (' + used.join(', ') + ' are all data).'
        : 'Use a column or list on the right, like ' + lhs + ' ~ m ' + hint + ' + b.' };
    }
    const xName = used[0];
    const rscope = {};
    const r = E.tryCompile(rhs, xName, { params: true, scope: rscope, fns: c.fns });
    if (r.error) return { error: r.error };
    if (!r.params.length) return { error: 'Give the formula at least one letter to fit, like m or b.' };
    const X = cols[xName], Y = cols[lhs];
    const same = X && Y && !inline[xName] && !inline[lhs] && !lists[xName] && !lists[lhs] && X.tableId === Y.tableId;
    return {
      kind: 'regression', fnRaw: r.fn, names: r.params, rscope: rscope, params: [],
      xName: xName, yName: lhs, inline: inline, rhs: rhs,
      periodic: /\b(sin|cos|tan)\b/.test(rhs),
      tableId: same ? Y.tableId : null, xCol: same ? X.colId : null, yCol: same ? Y.colId : null,
    };
  }


  /* ── Points of interest ──────────────────────────────────────────────
     What Desmos shows when you click a curve. Sampled across the visible x
     range, then refined: bisection for zeros and crossings, golden-section
     search for turning points. A sign change across a pole (tan x, 1/x) is
     not a zero, so every candidate is checked against the function itself. */

  function refineRoot(f, a, b, fa) {
    for (let k = 0; k < 64; k++) {
      const m = (a + b) / 2, fm = f(m);
      if (!Number.isFinite(fm)) return null;
      if (fm === 0) return m;
      if ((fa < 0) === (fm < 0)) { a = m; fa = fm; } else b = m;
    }
    return (a + b) / 2;
  }

  function refineTurn(f, a, b, isMax) {
    const g = (Math.sqrt(5) - 1) / 2;
    let c = b - g * (b - a), d = a + g * (b - a);
    let fc = f(c), fd = f(d);
    for (let k = 0; k < 90; k++) {
      if (isMax ? fc > fd : fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); }
    }
    return (a + b) / 2;
  }

  function dedupe(list, eps) {
    list.sort((p, q) => p.x - q.x);
    const out = [];
    list.forEach((p) => {
      const twin = out.find((q) => Math.abs(q.x - p.x) <= eps && Math.abs(q.y - p.y) <= Math.max(eps, 1e-9));
      if (!twin) { out.push({ x: p.x, y: p.y, types: [p.type] }); return; }
      if (twin.types.indexOf(p.type) < 0) twin.types.push(p.type);
    });
    return out;
  }

  function keyPoints(f, xLo, xHi, span, samples) {
    const N = samples || 1200;
    const xs = new Array(N + 1), ys = new Array(N + 1);
    for (let i = 0; i <= N; i++) { xs[i] = xLo + (xHi - xLo) * i / N; ys[i] = f(xs[i]); }
    const big = Math.max(1, span) * 1e4;
    const ok = (y) => Number.isFinite(y) && Math.abs(y) < big;
    const tol = 1e-7 * Math.max(1, span);
    const out = [];

    for (let i = 1; i <= N; i++) {
      const y0 = ys[i - 1], y1 = ys[i];
      if (!ok(y0) || !ok(y1)) continue;
      if (y0 === 0) { out.push({ x: xs[i - 1], y: 0, type: 'zero' }); continue; }
      if (y1 !== 0 && (y0 < 0) !== (y1 < 0)) {
        const r = refineRoot(f, xs[i - 1], xs[i], y0);
        if (r != null && Math.abs(f(r)) < tol) out.push({ x: r, y: 0, type: 'zero' });
      }
    }
    if (ys[N] === 0) out.push({ x: xs[N], y: 0, type: 'zero' });

    for (let i = 1; i < N; i++) {
      const a = ys[i - 1], b = ys[i], c = ys[i + 1];
      if (!ok(a) || !ok(b) || !ok(c)) continue;
      const d1 = b - a, d2 = c - b;
      let isMax = null;
      if (d1 > 0 && d2 <= 0) isMax = true;
      else if (d1 < 0 && d2 >= 0) isMax = false;
      if (isMax === null) continue;
      const x = refineTurn(f, xs[i - 1], xs[i + 1], isMax);
      const y = f(x);
      if (!ok(y)) continue;
      // A jump dressed up as a turn: the refined point must be at least as extreme.
      if (isMax ? y < b - tol : y > b + tol) continue;
      out.push({ x: x, y: y, type: isMax ? 'max' : 'min' });
      // A curve that touches zero without crossing (x²) has a zero there too.
      if (Math.abs(y) < tol) out.push({ x: x, y: 0, type: 'zero' });
    }

    if (xLo < 0 && xHi > 0) {
      const y = f(0);
      if (ok(y)) out.push({ x: 0, y: y, type: 'yint' });
    }
    return dedupe(out, (xHi - xLo) / N * 2).slice(0, 120);
  }

  function intersections(f, g, xLo, xHi, span, samples) {
    const N = samples || 900;
    const big = Math.max(1, span) * 1e4;
    const tol = 1e-7 * Math.max(1, span);
    const h = (x) => f(x) - g(x);
    const out = [];
    let px = xLo, ph = h(px), pf = f(px), pg = g(px);
    for (let i = 1; i <= N; i++) {
      const x = xLo + (xHi - xLo) * i / N;
      const fx = f(x), gx = g(x), hx = fx - gx;
      const okNow = Number.isFinite(hx) && Math.abs(fx) < big && Math.abs(gx) < big;
      const okPrev = Number.isFinite(ph) && Math.abs(pf) < big && Math.abs(pg) < big;
      if (okNow && okPrev) {
        if (ph === 0) out.push({ x: px, y: pf, type: 'cross' });
        else if (hx !== 0 && (ph < 0) !== (hx < 0)) {
          const r = refineRoot(h, px, x, ph);
          if (r != null && Math.abs(h(r)) < tol && Number.isFinite(f(r))) out.push({ x: r, y: f(r), type: 'cross' });
        }
      }
      px = x; ph = hx; pf = fx; pg = gx;
    }
    return out;
  }

  const KP_NAMES = { zero: 'zero', max: 'maximum', min: 'minimum', yint: 'y-intercept', cross: 'intersection' };

  /* ── View geometry ───────────────────────────────────────────────────── */

  function mapper(v, fr) {
    const kx = fr.pw / (v.xHi - v.xLo), ky = fr.ph / (v.yHi - v.yLo);
    return {
      kx: kx, ky: ky,
      sx: (x) => fr.L + (x - v.xLo) * kx,
      sy: (y) => fr.T + (v.yHi - y) * ky,
      ix: (px) => v.xLo + (px - fr.L) / kx,
      iy: (py) => v.yHi - (py - fr.T) / ky,
    };
  }

  /* Colours for a saved image or a print. On screen the stylesheet decides.

     Three backgrounds (Azfer, 2026-09-30): white paper, the planner's own dark
     blue, and black. White used to be drawn in pale greys — grid #f1f4f8,
     numbers #334155 at normal weight — and on a printer the grid, the axis
     numbers and the lighter lines all but vanished, so it is heavier now.
     `mono` is for a black-and-white printer: every line and point in one ink,
     told apart by their dashes. */
  const INKS = {
    white: { bg: '#ffffff', gmin: '#d5dbe4', gmaj: '#9ba6b5', axis: '#0f172a', frame: '#0f172a',
      tick: '#0f172a', text: '#000000', leg: '#ffffff', legLine: '#94a3b8', mono: '#000000', paper: true },
    planner: { bg: '#0B0F1A', gmin: 'rgba(255,255,255,.07)', gmaj: 'rgba(255,255,255,.17)', axis: '#cbd5e1', frame: '#94a3b8',
      tick: '#cbd5e1', text: '#f1f5f9', leg: '#121826', legLine: 'rgba(255,255,255,.18)', mono: '#ffffff', paper: false },
    black: { bg: '#000000', gmin: '#1c1c1c', gmaj: '#3b3b3b', axis: '#e5e5e5', frame: '#a3a3a3',
      tick: '#e5e5e5', text: '#ffffff', leg: '#0a0a0a', legLine: '#404040', mono: '#ffffff', paper: false },
  };
  const FONT = 'font-family:Helvetica,Arial,sans-serif';
  function printStyles(K) {
    const halo = ';paint-order:stroke;stroke:' + K.bg;
    return {
      'flg-bgall': 'fill:' + K.bg,
      'flg-plotbg': 'fill:' + K.bg,
      'flg-gmin': 'stroke:' + K.gmin + ';stroke-width:1',
      'flg-gmaj': 'stroke:' + K.gmaj + ';stroke-width:1.2',
      // The x = 0 and y = 0 lines: the darkest, heaviest lines on the page, so
      // they stand out from the grid on paper (Azfer, 2026-09-30).
      'flg-axis': 'stroke:' + K.axis + ';stroke-width:2.8',
      'flg-zero': 'stroke:' + K.axis + ';stroke-width:2.6',
      'flg-frame': 'stroke:' + K.frame + ';stroke-width:1.6;fill:none',
      'flg-tick': 'fill:' + K.tick + ';font-size:14px;font-weight:600;' + FONT,
      'flg-tick flg-halo': 'fill:' + K.tick + ';font-size:14px;font-weight:600;' + FONT + halo + ';stroke-width:3px',
      'flg-axlabel': 'fill:' + K.text + ';font-size:16px;font-weight:700;' + FONT,
      'flg-axlabel flg-halo': 'fill:' + K.text + ';font-size:16px;font-weight:700;' + FONT + halo + ';stroke-width:4px',
      'flg-title': 'fill:' + K.text + ';font-size:20px;font-weight:700;' + FONT,
      'flg-leg': 'fill:' + K.leg + ';fill-opacity:.95;stroke:' + K.legLine + ';stroke-width:1',
      'flg-legt': 'fill:' + K.text + ';font-size:13.5px;' + FONT,
      'flg-pinbox': 'fill:' + K.leg + ';stroke:' + K.legLine + ';stroke-width:1',
      'flg-pint': 'fill:' + K.text + ';font-size:12px;' + FONT,
    };
  }
  let PRINT = printStyles(INKS.white);
  function inkOf(ink) { return INKS[ink && ink.bg] || INKS.white; }

  /** A series colour made dark enough to print: pale cyan and yellow on white
      paper came out barely there. Darker colours are left as they are. */
  function forPaper(c) {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) return c;
    const n = parseInt(m[1], 16), rgb = [n >> 16 & 255, n >> 8 & 255, n & 255];
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    if (L <= 0.22) return c;
    const k = Math.sqrt(0.22 / L);
    return '#' + rgb.map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('');
  }
  /** Finish an exported drawing for its background: one ink for a black-and-
      white printer, pale colours darkened for paper, and every line and point
      a little heavier, since a printer loses the thin ones. */
  function inkSVG(svg, K, mono) {
    return svg
      .replace(/(stroke|fill)="([^"]+)"/g, (m0, a, c) => {
        if (/^(none|transparent|#fff|#ffffff|white)$/i.test(c) || /^url\(/.test(c) || /^rgba\(0,\s*0,\s*0/.test(c)) return m0;
        // The number on a manual line's badge: the badge's own background colour.
        if (c === '#0b0d12') return mono ? a + '="' + K.bg + '"' : m0;
        if (mono) return a + '="' + K.mono + '"';
        return K.paper ? a + '="' + forPaper(c) + '"' : m0;
      })
      // In one ink a manual line would look like the fit beside it: dash-dot it.
      .replace(/stroke-dasharray="1 0"/g, mono ? 'stroke-dasharray="12 4 2 4"' : 'stroke-dasharray="1 0"')
      .replace(/stroke-width="([\d.]+)"/g, (m0, w) => 'stroke-width="' + (+w * 1.35).toFixed(2) + '"')
      .replace(/(<circle class="flg-pt"[^>]*?) r="([\d.]+)"/g, (m0, pre, r) => pre + ' r="' + (+r * 1.3).toFixed(1) + '"');
  }
  function cls(name, print) {
    return 'class="' + name + '"' + (print && PRINT[name] ? ' style="' + PRINT[name] + '"' : '');
  }

  /* ── Popovers and menus ──────────────────────────────────────────────
     One at a time, anchored to the button that opened it, and closed by a
     click anywhere else or Escape. Appended to <body> so a rail that scrolls
     or clips cannot crop them. */
  let POP = null;
  function closePop() {
    if (!POP) return;
    const p = POP;
    POP = null;
    document.removeEventListener('pointerdown', p.off, true);
    document.removeEventListener('keydown', p.key, true);
    if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
    if (p.onClose) p.onClose();
  }
  function openPop(anchor, html, onMount, onClose) {
    closePop();
    const el = document.createElement('div');
    el.className = 'flg-pop';
    el.setAttribute('role', 'dialog');
    el.innerHTML = html;
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = clamp(r.left, 8, Math.max(8, vw - w - 8));
    let top = r.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    const off = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePop(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); if (anchor.focus) anchor.focus(); } };
    POP = { el: el, off: off, key: key, onClose: onClose };
    setTimeout(() => {
      if (POP && POP.el === el) {
        document.addEventListener('pointerdown', off, true);
        document.addEventListener('keydown', key, true);
      }
    }, 0);
    if (onMount) onMount(el);
    return el;
  }
  function openMenu(anchor, entries) {
    const html = '<div class="flg-menu" role="menu">' + entries.map((e, i) =>
      '<button type="button" role="menuitem" class="flg-menu-i' + (e.danger ? ' is-danger' : '') + '" data-mi="' + i + '">'
      + (e.icon || '') + '<span>' + esc(e.label) + '</span></button>').join('') + '</div>';
    openPop(anchor, html, (el) => {
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-mi]');
        if (!b) return;
        const e = entries[+b.dataset.mi];
        closePop();
        if (e && e.run) e.run();
      });
      const first = el.querySelector('button');
      if (first) first.focus();
    });
  }

  function toast(msg, kind) {
    try {
      if (typeof window.showToast === 'function') { window.showToast(msg, kind || 'info'); return; }
    } catch (e) {}
    const n = document.createElement('div');
    n.className = 'flg-toast' + (kind ? ' flg-toast--' + kind : '');
    n.setAttribute('role', 'status');
    n.textContent = msg;
    document.body.appendChild(n);
    setTimeout(() => { n.classList.add('flg-toast--out'); }, 2600);
    setTimeout(() => { if (n.parentNode) n.parentNode.removeChild(n); }, 3200);
  }

  /* ══ The grapher ═══════════════════════════════════════════════════════ */

  function Grapher(host, opts) {
    const o = opts || {};
    this.host = host;
    this.kind = o.mode === 'functions' ? 'functions' : 'data';
    this.surface = o.surface === 'planner' ? 'planner' : 'standalone';
    this.uid = 'flg' + Math.random().toString(36).slice(2, 8);
    this.scope = {};
    this.cache = new Map();         // item id → { src, res }
    this.active = null;             // the expression whose key points show
    this.pins = [];                 // key-point labels clicked to stay
    this.cloud = null;              // { id, title } once saved
    this.dirty = false;
    this.listeners = {};
    this.railHidden = false;
    this.resPos = null;
    this.undoStack = [];
    this.redoStack = [];
    this.doc = blankDoc(this.kind);
    if (this.surface === 'planner') {
      this.doc = normaliseDoc(readJSON(WORK_KEYS[this.kind], null), this.kind);
      const c = readJSON(WORK_KEYS[this.kind] + '_cloud', null);
      if (c && typeof c.id === 'string') this.cloud = { id: c.id, title: str(c.title, 120) };
      this._stored = storedText(this.kind);
    }
    this.syncScope();
    this.syncParams();
    this.build();
  }

  Grapher.prototype.on = function (ev, fn) {
    (this.listeners[ev] = this.listeners[ev] || []).push(fn);
  };
  Grapher.prototype.emit = function (ev, arg) {
    (this.listeners[ev] || []).forEach((fn) => { try { fn(arg); } catch (e) {} });
  };
  Grapher.prototype.$ = function (suffix) { return document.getElementById(this.uid + suffix); };

  /** Something about the graph itself changed (not merely where you are looking). */
  Grapher.prototype.touch = function () {
    this.dirty = true;
    clearTimeout(this._histT);
    this._histT = setTimeout(() => this.commitHistory(), 400);
    this.emit('change');
    if (this.surface !== 'planner') return;
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.persistLocal(), 350);
  };
  Grapher.prototype.persistLocal = function () {
    if (this.surface !== 'planner') return;
    clearTimeout(this._saveT);
    this._saveT = 0;
    writeJSON(WORK_KEYS[this.kind], this.doc);
    writeJSON(WORK_KEYS[this.kind] + '_cloud', this.cloud);
    this._stored = storedText(this.kind);
  };

  /* ── Undo and redo ──────────────────────────────────────────────────
     Edits settle for 400ms before they become one step, so typing "9.81"
     is one undo, not four. Where you are looking (pan and zoom) is not an
     edit and is not recorded. Inside a text box the browser's own undo
     still handles the letters; this is for everything else — a deleted
     row, a removed column, a colour. */
  Grapher.prototype.commitHistory = function () {
    const now = JSON.stringify(this.doc);
    if (this._snap != null && now !== this._snap) {
      this.undoStack.push(this._snap);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
    }
    this._snap = now;
    this.paintHistory();
  };
  Grapher.prototype.stepHistory = function (back) {
    clearTimeout(this._histT);
    this.commitHistory();
    const from = back ? this.undoStack : this.redoStack;
    const to = back ? this.redoStack : this.undoStack;
    if (!from.length) return false;
    to.push(this._snap);
    const json = from.pop();
    this.stopPlay();
    closePop();
    this.doc = normaliseDoc(JSON.parse(json), this.kind);
    /* The snapshot is the normalised doc, not the stored text: if the two
       differed at all (even in key order) the next commit saw a "change",
       pushed it, and wiped the redo stack before redo could use it. */
    this._snap = JSON.stringify(this.doc);
    this.cache.clear();
    this.pins = [];
    this.syncScope();
    this.syncParams();
    this.renderItems();
    this.renderParams();
    this._resHTML = null;
    this.dirty = true;
    this.persistLocal();
    this.draw();
    this.paintHistory();
    this.emit('change');
    return true;
  };
  /* ── Clear all ──────────────────────────────────────────────────────
     Back to a fresh graph: one empty table, no title, labels, fits beyond
     the default, manual lines or window. It is one undo step, so a slip is
     one click to reverse — no "are you sure?" in the way of the common case.
     The link to a saved copy is dropped too, so the next Save makes a new
     graph instead of overwriting the saved one with a blank. */
  function docIsBlank(doc) {
    if (doc.title || doc.xLabel || doc.yLabel || doc.xUnit || doc.yUnit) return false;
    if (doc.win && doc.win.auto === false) return false;
    if (doc.items.length > 1 || Object.keys(doc.params || {}).length) return false;
    return doc.items.every((it) => it.type === 'expr'
      ? !String(it.src || '').trim()
      : it.cols.length <= 2 && !(it.manuals || []).length && !it.minmax
        && it.rows.every((r) => r.every((c) => !String(c == null ? '' : c).trim())));
  }
  Grapher.prototype.clearAll = function () {
    if (docIsBlank(this.doc)) { toast('Nothing to clear — the graph is already empty.'); return; }
    clearTimeout(this._histT);
    this.commitHistory();
    this.stopPlay();
    closePop();
    this.doc = blankDoc(this.kind);
    this.cloud = null;
    this.cache.clear();
    this.pins = [];
    this.active = null;
    this.resPos = null;
    this._resHTML = null;
    this._kpKey = null;
    this.syncScope();
    this.syncParams();
    this.renderItems();
    this.renderParams();
    this.commitHistory();
    this.dirty = false;
    this.persistLocal();
    this.draw();
    this.emit('change');
    toast('Cleared. Undo brings it all back.');
  };

  Grapher.prototype.paintHistory = function () {
    const u = this.root && this.root.querySelector('[data-hist="undo"]');
    const r = this.root && this.root.querySelector('[data-hist="redo"]');
    if (u) u.disabled = !this.undoStack.length;
    if (r) r.disabled = !this.redoStack.length;
  };

  /* ── Parsing, cached per item ───────────────────────────────────────── */

  Grapher.prototype.parsed = function (it) {
    const ctx = this.ctx();
    const c = this.cache.get(it.id);
    if (c && c.src === it.src && c.sig === this._ctxSig) return c.res;
    const res = parseExpr(it.src, this.scope, ctx);
    this.cache.set(it.id, { src: it.src, sig: this._ctxSig, res: res });
    return res;
  };

  /* ── What the rows define for each other ─────────────────────────────
     A row can define a function (f(x) = …), a number (a = 4), or fit numbers
     by regression (y1 ~ m x1 + b); every other row can then use them. The
     names are gathered by pattern before anything is compiled, so a row can
     use f even if f is defined further down. */
  Grapher.prototype.ctx = function () {
    const fnNames = [];
    this.doc.items.forEach((it) => {
      if (it.type !== 'expr') return;
      const m = FNDEF_RE.exec(it.src || '');
      if (m && !isBuiltin(m[1]) && !/^[xy]$/i.test(m[1]) && fnNames.indexOf(m[1]) < 0) fnNames.push(m[1]);
    });
    const columns = {};
    this.doc.items.forEach((t) => {
      if (t.type !== 'table') return;
      t.cols.forEach((c) => {
        if (c.role !== 'unc' && c.name && NAME_OK.test(c.name) && !columns[c.name]) columns[c.name] = { tableId: t.id, colId: c.id };
      });
    });
    const lists = {};
    this.doc.items.forEach((it) => {
      if (it.type !== 'expr') return;
      const m = LISTDEF_RE.exec(it.src || '');
      if (!m || /^[xy]$/i.test(m[1]) || lists[m[1]]) return;
      const lv = parseListBody(m[2]);
      if (!lv.error) lists[m[1]] = lv.values;
    });
    const sig = fnNames.join(',') + '|' + Object.keys(columns).map((k) => k + ':' + columns[k].tableId + '.' + columns[k].colId).join(',')
      + '|' + Object.keys(lists).map((k) => k + '=' + lists[k].join(',')).join(';');
    if (sig !== this._ctxSig || !this._ctxObj) {
      this._ctxSig = sig;
      const self = this;
      const fns = {};
      fnNames.forEach((name) => {
        fns[name] = function (v) {
          const impl = self._fnImpl && self._fnImpl[name];
          // f(x) = f(x) + 1 would recurse forever; a depth limit turns it into a gap.
          if (!impl || (self._depth || 0) > 60) return NaN;
          self._depth = (self._depth || 0) + 1;
          try { return impl(v); } finally { self._depth--; }
        };
      });
      this._ctxObj = { fns: fns, columns: columns, lists: lists };
    }
    return this._ctxObj;
  };

  /** Names that rows define: they are numbers, not sliders. */
  Grapher.prototype.definedNames = function () {
    const out = {};
    this.doc.items.forEach((it) => {
      if (it.type !== 'expr') return;
      const p = this.parsed(it);
      if (!p || p.error) return;
      if (p.kind === 'def') out[p.name] = true;
      if (p.kind === 'regression') p.names.forEach((n) => { out[n] = true; });
    });
    return out;
  };

  /**
   * Work out every definition before drawing: user functions, then numbers
   * (twice, so "b = 2a" works whichever row comes first), then regressions,
   * whose fitted letters become numbers the other rows can use.
   */
  Grapher.prototype.resolve = function () {
    const rows = this.doc.items.filter((i) => i.type === 'expr').map((it) => ({ it: it, p: this.parsed(it) }));
    this._fnImpl = {};
    rows.forEach((r) => { if (r.p && r.p.defFn && r.p.fn) this._fnImpl[r.p.defFn] = r.p.fn; });
    this.defined = {};
    for (let pass = 0; pass < 2; pass++) {
      rows.forEach((r) => {
        if (!r.p || r.p.kind !== 'def') return;
        const v = r.p.value(0);
        this.scope[r.p.name] = v;
        this.defined[r.p.name] = v;
      });
    }
    rows.forEach((r) => {
      if (!r.p || r.p.kind !== 'regression') return;
      const fit = this.fitRegression(r.it, r.p);
      if (fit && fit.values) fit.names.forEach((nm, i) => { this.scope[nm] = fit.values[i]; this.defined[nm] = fit.values[i]; });
    });
  };

  /** The numbers of a column or list, by name (NaN where a cell is blank). */
  Grapher.prototype.seriesOf = function (name, inline) {
    if (inline && inline[name]) return inline[name];
    const c = this.ctx();
    if (c.lists && c.lists[name]) return c.lists[name];
    const col = c.columns && c.columns[name];
    if (!col) return [];
    const t = this.item(col.tableId);
    if (!t) return [];
    const ct = computeTable(t);
    return (ct.rows || []).map((r) => r.v[col.colId]);
  };
  /** Paired, finite (x, y) readings for a regression or a points row. */
  Grapher.prototype.seriesPairs = function (xName, yName, inline) {
    const xs = this.seriesOf(xName, inline), ys = this.seriesOf(yName, inline);
    const out = [];
    for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
      if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) out.push({ x: xs[i], y: ys[i] });
    }
    return out;
  };

  /* Where the fitter starts. From all-ones a sine or a logistic curve lands
     in the wrong valley and reports R² ≈ 0, so it starts from many places —
     ones, the data's own scale, a spread of magnitudes and, for anything with
     sin/cos in it, a grid of frequencies across the x range — and keeps the
     best. The spread is seeded, so the same data always gives the same fit. */
  function regressionStarts(k, xs, ys, periodic) {
    const starts = [];
    const lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
    const xlo = Math.min.apply(null, xs), xhi = Math.max.apply(null, xs);
    const amp = (hi - lo) / 2 || 1, mid = (hi + lo) / 2, span = (xhi - xlo) || 1;
    const fill = (f) => { const a = []; for (let i = 0; i < k; i++) a.push(f(i)); return a; };
    starts.push(fill(() => 1));
    starts.push(fill(() => 0.1));
    starts.push(fill(() => -1));
    starts.push(fill((i) => (i === 0 ? amp : i === k - 1 ? mid : 1)));
    starts.push(fill((i) => (i === 0 ? hi : 0.1)));
    let seed = 20260925;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let n = 0; n < 24; n++) starts.push(fill(() => (rnd() < 0.5 ? -1 : 1) * Math.pow(10, rnd() * 4 - 2)));
    if (periodic) {
      for (let j = 0; j < k; j++) {
        for (let f = 1; f <= 12; f++) {
          const w = (2 * Math.PI * f) / (2 * span);
          starts.push(fill((i) => (i === j ? w : i === 0 ? amp : i === k - 1 ? mid : 0.5)));
          starts.push(fill((i) => (i === j ? w : i === 0 ? amp : i === k - 1 ? mid : -0.5)));
        }
      }
    }
    return starts;
  }
  function sumSq(model, q, xs, ys) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) {
      const d = ys[i] - model(q, xs[i]);
      if (!Number.isFinite(d)) return Infinity;
      s += d * d;
    }
    return s;
  }
  /** Best of many Levenberg–Marquardt runs. */
  function fitManyStarts(F, names, model, xs, ys, periodic) {
    const k = names.length;
    const ranked = regressionStarts(k, xs, ys, periodic)
      .map((q) => ({ q: q, s: sumSq(model, q, xs, ys) }))
      .filter((o) => Number.isFinite(o.s))
      .sort((a, b) => a.s - b.s);
    // The all-ones start always runs; beyond it, the most promising starts
    // (and every frequency start, whose first error says little).
    const runs = ranked.slice(0, periodic ? 30 : 14);
    let best = null, bestS = Infinity;
    for (let i = 0; i < runs.length; i++) {
      let res;
      try { res = F.nonlinear('regression', names, model, runs[i].q.slice(), xs, ys); } catch (e) { continue; }
      if (!res || res.error || !res.values) continue;
      const s2 = sumSq(model, res.values, xs, ys);
      // (Infinity − Infinity is NaN, so the first result is taken explicitly.)
      if (Number.isFinite(s2) && (!best || s2 < bestS * (1 - 1e-12))) { best = res; bestS = s2; }
      if (bestS < 1e-18) break;
    }
    return best || { error: 'No values of ' + names.join(', ') + ' fit these points — try a different formula, or check the readings.' };
  }

  /** Fit a y1 ~ … row to its data. Cached until the row or the readings change. */
  Grapher.prototype.fitRegression = function (it, p) {
    const F = window.FluxLabFit;
    if (!F || !F.nonlinear) return null;
    let pts;
    if (p.tableId) {
      const t = this.item(p.tableId);
      if (!t) return null;
      pts = tablePoints({ cols: t.cols, rows: t.rows, xCol: p.xCol, yCol: p.yCol });
    } else pts = this.seriesPairs(p.xName, p.yName, p.inline);
    const log = !!it.logMode;
    const fixed = p.names.filter((n) => this.defined && this.defined[n] !== undefined && !(this._regOwn && this._regOwn[n] === it.id));
    const free = p.names.filter((n) => fixed.indexOf(n) < 0);
    const sig = JSON.stringify([it.src, pts.map((q) => [q.x, q.y]), fixed.map((n) => this.scope[n]), log]);
    this._regCache = this._regCache || {};
    const hit = this._regCache[it.id];
    if (hit && hit.sig === sig) return hit.fit;
    let fit;
    const usable = log ? pts.filter((q) => q.y > 0) : pts;
    if (log && usable.length < pts.length) {
      fit = { error: 'Log mode fits ln(y), so every y needs to be above zero — ' + (pts.length - usable.length) + ' reading' + (pts.length - usable.length === 1 ? ' is' : 's are') + ' not.' };
    } else if (usable.length < free.length) {
      fit = { error: 'This fits ' + free.length + ' number' + (free.length === 1 ? '' : 's') + ', so it needs at least ' + free.length + ' points with both values filled in.' };
    } else if (!free.length) {
      fit = { error: 'Every letter here is already defined, so there is nothing left to fit.' };
    } else {
      const self = this;
      const model = (q, x) => {
        for (let i = 0; i < free.length; i++) p.rscope[free[i]] = q[i];
        for (let j = 0; j < fixed.length; j++) p.rscope[fixed[j]] = self.scope[fixed[j]];
        return p.fnRaw(x);
      };
      const xs = usable.map((q) => q.x), ys = usable.map((q) => q.y);
      /* Log mode, as in Desmos: fit ln y against ln of the model. It weights
         every reading by its relative error, which is what an exponential or
         power law usually wants. */
      const fitModel = log ? (q, x) => Math.log(model(q, x)) : model;
      const fitYs = log ? ys.map(Math.log) : ys;
      const res = fitManyStarts(F, free, fitModel, xs, fitYs, p.periodic);
      if (res.error) fit = { error: res.error };
      else {
        const vals = res.values.slice();
        const fn = (x) => model(vals, x);
        const residuals = usable.map((q) => ({ x: q.x, e: q.y - fn(q.x) }));
        let sse = 0;
        residuals.forEach((r) => { sse += r.e * r.e; });
        // Pearson r, shown when the fitted curve is a straight line — as Desmos does.
        const a0 = fn(0), a1 = fn(1), a2 = fn(2);
        const straight = [a0, a1, a2].every(Number.isFinite) && Math.abs((a2 - a1) - (a1 - a0)) <= 1e-9 * Math.max(1, Math.abs(a1 - a0));
        let r = null;
        if (straight && xs.length > 2) {
          const mx = xs.reduce((s2, v) => s2 + v, 0) / xs.length, my = ys.reduce((s2, v) => s2 + v, 0) / ys.length;
          let sxy = 0, sxx = 0, syy = 0;
          for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
          if (sxx > 0 && syy > 0) r = sxy / Math.sqrt(sxx * syy);
        }
        fit = { names: free, values: vals, params: res.params, r2: res.r2, fn: fn, n: usable.length,
          rmse: Math.sqrt(sse / usable.length), r: r, residuals: residuals, log: log };
        this._regOwn = this._regOwn || {};
        free.forEach((n) => { this._regOwn[n] = it.id; });
      }
    }
    this._regCache[it.id] = { sig: sig, fit: fit };
    return fit;
  };

  /* ── One-click regressions ──────────────────────────────────────────
     Desmos makes you type y₁ ~ m x₁ + b. Here a table offers the usual
     models; picking one writes the row for you, with letters that are not
     already taken, so two regressions never fight over "m". */
  const REG_MODELS = [
    { id: 'linear', name: 'Linear', tpl: 'Y ~ m X + b', letters: 'mb' },
    { id: 'proportional', name: 'Proportional', tpl: 'Y ~ k X', letters: 'k' },
    { id: 'quadratic', name: 'Quadratic', tpl: 'Y ~ a X^2 + b X + c', letters: 'abc' },
    { id: 'cubic', name: 'Cubic', tpl: 'Y ~ a X^3 + b X^2 + c X + d', letters: 'abcd' },
    { id: 'exponential', name: 'Exponential', tpl: 'Y ~ a e^(k X)', letters: 'ak' },
    { id: 'power', name: 'Power', tpl: 'Y ~ a X^b', letters: 'ab' },
    { id: 'logarithmic', name: 'Logarithmic', tpl: 'Y ~ a + b ln(X)', letters: 'ab' },
    { id: 'logistic', name: 'Logistic', tpl: 'Y ~ c / (1 + a e^(-k X))', letters: 'cak' },
    { id: 'sine', name: 'Sinusoidal', tpl: 'Y ~ a sin(b X + c) + d', letters: 'abcd' },
  ];
  Grapher.prototype.takenLetters = function () {
    const out = {};
    Object.keys(this.doc.params || {}).forEach((k) => { out[k] = true; });
    Object.keys(this.definedNames()).forEach((k) => { out[k] = true; });
    this.doc.items.forEach((it) => {
      if (it.type !== 'expr') return;
      const p = this.parsed(it);
      if (p && p.params) p.params.forEach((k) => { out[k] = true; });
    });
    ['x', 'y', 'e'].forEach((k) => { out[k] = true; });
    return out;
  };
  Grapher.prototype.regressionTemplate = function (model, xName, yName) {
    const taken = this.takenLetters();
    const pool = 'mbkacdpqrstuvwfghjn'.split('');
    const map = {};
    model.letters.split('').forEach((l) => {
      let pick = taken[l] ? null : l;
      if (!pick) pick = pool.find((q) => !taken[q] && !Object.values(map).includes(q)) || l;
      map[l] = pick;
      taken[pick] = true;
    });
    return model.tpl.replace(/\b([a-z])\b/g, (m, l) => (map[l] && model.letters.indexOf(l) >= 0 ? map[l] : m))
      .replace(/\bX\b/g, xName).replace(/\bY\b/g, yName);
  };
  Grapher.prototype.regressionPop = function (t, anchor) {
    const self = this;
    const values = this.plotCols(t);
    const xc = t.cols.find((c) => c.id === t.xCol) || values[0];
    const yc = t.cols.find((c) => c.id === t.yCol) || values[1] || values[0];
    if (!xc || !yc || !xc.name || !yc.name || !NAME_OK.test(xc.name) || !NAME_OK.test(yc.name)) {
      toast('Give the table\'s x and y columns names like x1 and y1 first.', 'warning');
      return;
    }
    const html = '<div class="flg-fitpop flg-regpop"><div class="flg-fitpop-h">Fit ' + esc(yc.name) + ' against ' + esc(xc.name) + '</div>'
      + REG_MODELS.map((m) => '<button type="button" class="flg-fitopt flg-regopt" data-reg="' + m.id + '"><span><b>' + esc(m.name) + '</b>'
        + '<small>' + esc(self.regressionTemplate(m, xc.name, yc.name)) + '</small></span></button>').join('')
      + '</div>';
    openPop(anchor, html, (el) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-reg]');
        if (!b) return;
        const m = REG_MODELS.find((q) => q.id === b.dataset.reg);
        closePop();
        if (m) self.addRegression(t, self.regressionTemplate(m, xc.name, yc.name));
      });
    });
  };
  Grapher.prototype.addRegression = function (t, src) {
    const at = this.doc.items.indexOf(t);
    const it = blankExpr(this.doc.items.length, src);
    it.colour = t.colour;
    this.doc.items.splice(at + 1, 0, it);
    this.cache.clear();
    this.syncParams();
    this.touch();
    this.renderItems();
    this.renderParams();
    this.draw();
  };

  Grapher.prototype.regressionOf = function (it) {
    const hit = this._regCache && this._regCache[it.id];
    return hit ? hit.fit : null;
  };

  Grapher.prototype.syncScope = function () {
    Object.keys(this.scope).forEach((k) => { delete this.scope[k]; });
    Object.keys(this.doc.params).forEach((k) => { this.scope[k] = this.doc.params[k].v; });
  };

  /** Make sure every letter in use has a slider and no slider outlives its letter.
      Returns true when the set of sliders changed. */
  Grapher.prototype.syncParams = function () {
    const used = [];
    const defined = this.definedNames();
    this.doc.items.forEach((it) => {
      if (it.type !== 'expr') return;
      const p = this.parsed(it);
      if (p && p.params) p.params.forEach((q) => { if (used.indexOf(q) < 0 && !defined[q]) used.push(q); });
    });
    let changed = false;
    used.forEach((q) => {
      if (!this.doc.params[q]) {
        this.doc.params[q] = { v: 1, min: -10, max: 10, step: 0.1 };
        this.scope[q] = 1;
        changed = true;
      }
    });
    Object.keys(this.doc.params).forEach((q) => {
      if (used.indexOf(q) < 0) { delete this.doc.params[q]; delete this.scope[q]; changed = true; }
    });
    return changed;
  };

  /* ── Layout ─────────────────────────────────────────────────────────── */

  Grapher.prototype.build = function () {
    const u = this.uid, data = this.kind === 'data';
    this.host.innerHTML = '<div class="flg flg--' + this.kind + ' flg--' + this.surface + '" id="' + u + 'Root">'
      + '<aside class="flg-rail" id="' + u + 'Rail" aria-label="' + (data ? 'Tables and equations' : 'Equations') + '">'
      +   '<div class="flg-items" id="' + u + 'Items"></div>'
      +   '<div class="flg-params" id="' + u + 'Params"></div>'
      +   '<div class="flg-addbar">'
      +     '<button type="button" class="flg-add" data-add="expr" title="Add an equation" aria-label="Add an equation">'
      +       ICON.plus + ICON.fn + '</button>'
      +     '<button type="button" class="flg-add" data-add="table" title="Add a table" aria-label="Add a table">'
      +       ICON.plus + ICON.table + '</button>'
      +     (importer() ? '<button type="button" class="flg-add flg-import" data-import title="Import a table: scan a photo, or open a CSV or Excel file" aria-label="Import a table">'
      +       ICON.upload + '</button>' : '')
      +     '<button type="button" class="flg-kbbtn" data-kb title="Maths keyboard" aria-label="Maths keyboard" aria-pressed="false">' + ICON.keyboard + '</button>'
      +     '<span class="flg-hist">'
      +       '<button type="button" data-hist="undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>' + ICON.undo + '</button>'
      +       '<button type="button" data-hist="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled>' + ICON.redo + '</button>'
      +     '</span>'
      +     (data ? '<button type="button" class="flg-clear" data-clearall title="Clear everything and start again (Undo brings it back)" aria-label="Clear all">'
      +       ICON.trash + '</button>' : '')
      +   '</div>'
      + '</aside>'
      + '<section class="flg-stage" id="' + u + 'Stage" aria-label="Graph">'
      +   '<div class="flg-plot" id="' + u + 'Plot"></div>'
      +   '<div class="flg-trace" id="' + u + 'Trace" hidden><i></i><span></span></div>'
      +   '<div class="flg-results" id="' + u + 'Res" hidden></div>'
      +   '<button type="button" class="flg-railbtn" data-tool="rail" title="Show or hide the list" aria-label="Show or hide the list">' + ICON.rail + '</button>'
      +   '<div class="flg-tools" role="toolbar" aria-label="View">'
      +     '<button type="button" data-tool="in" title="Zoom in" aria-label="Zoom in">' + ICON.plus + '</button>'
      +     '<button type="button" data-tool="out" title="Zoom out" aria-label="Zoom out">' + ICON.minus + '</button>'
      +     '<button type="button" data-tool="home" title="' + (data ? 'Fit to the data' : 'Back to the start') + '" aria-label="Reset the view">' + ICON.home + '</button>'
      +     '<button type="button" data-tool="win" class="flg-tool-window" title="Window, title and axes" aria-label="Window, title and axes">' + ICON.window + '</button>'
      +   '</div>'
      + '</section>'
      + '<div class="flg-kb" id="' + u + 'Kb" role="group" aria-label="Maths keyboard" hidden></div>'
      + '</div>';

    this.root = this.$('Root');
    this.renderItems();
    this.renderParams();
    this.wire();
    this.attachStage();
    this._snap = JSON.stringify(this.doc);
    const self = this;
    this._onKey = function (e) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = (e.key || '').toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      const a = document.activeElement;
      // A text box keeps its own undo for the letters being typed. A maths
      // field has none of its own, so there the graph's undo steps back.
      const inMath = !!(a && a.closest && a.closest('.flg-mq'));
      if (a && !inMath && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !a.readOnly && /^(text|search|)$/.test(a.type || '')))) return;
      // In the planner, only while you are working in the grapher.
      if (self.surface === 'planner' && !(a && self.root.contains(a))) return;
      if (document.querySelector('.fgc-back, .fgt-layer')) return;
      const back = k === 'z' && !e.shiftKey;
      if (self.stepHistory(back)) {
        e.preventDefault();
        // The rows were redrawn; stay in the equation you were typing in.
        if (inMath && self.active) self.focusExpr(self.active);
      }
    };
    document.addEventListener('keydown', this._onKey);
    if (this.kind === 'functions') {
      const first = this.doc.items.find((i) => i.type === 'expr' && !i.hidden);
      this.active = first ? first.id : null;
      this.root.querySelectorAll('.flg-item--expr').forEach((el) => el.classList.toggle('is-active', el.dataset.id === this.active));
      let kbWanted = false;
      try { kbWanted = localStorage.getItem(KB_KEY) === '1'; } catch (e) {}
      if (kbWanted) this.toggleKeypad(true);
    }
    this.draw();
  };

  /* ── The rail ───────────────────────────────────────────────────────── */

  /* ── Typeset equations ─────────────────────────────────────────────────
     Desmos shows y = x² with an italic y and a raised 2; this showed the raw
     "y=x^2" in a code font. The typed text stays the source of truth — it is
     what is parsed, saved and edited — and a typeset copy sits over it
     whenever the field is not being typed in, with a live one beneath it
     while it is. The typesetting is flux-formula-typeset.js, the same one the
     formula sheets use, after a few grapher spellings are mapped to what it
     reads: x1 → x₁ (Desmos writes x_1), sqrt( → √(, pi → π, <= → ≤. */
  const SUBDIGIT = '₀₁₂₃₄₅₆₇₈₉';
  function typesetExpr(src) {
    const T = window.FluxFormulaTypeset;
    const raw = String(src || '').trim();
    if (!T || !raw) return '';
    let t = raw
      .replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠')
      .replace(/\bsqrt\s*\(/g, '√(')
      .replace(/\bpi\b/g, 'π').replace(/\btheta\b/g, 'θ')
      // A letter's trailing digits are its subscript (x1, y12, and the x1
      // in "ax1"), not a number after it. "1e5" and "sin2" are left alone.
      .replace(/([A-Za-zα-ωΑ-Ω]+)(\d+)(?![\d.])/g, (m, letters, d, off, str) => {
        if (/[\d.]/.test(str.charAt(off - 1))) return m;
        if (/^(a?(sin|cos|tan|sec|csc|cot)h?|arc(sin|cos|tan)|exp|sqrt|abs|ln)$/i.test(letters)) return m;
        return letters + d.replace(/\d/g, (x) => SUBDIGIT[+x]);
      });
    try { return T.toHtml(t); } catch (e) { return ''; }
  }
  /** True when the typeset copy says more than the raw text does. */
  function isFormatted(html) { return /<(sup|sub)>|tx-frac|tx-sqrt|[√≤≥≠πθ]/.test(html); }

  Grapher.prototype.exprHTML = function (it, n) {
    const p = this.parsed(it);
    const err = p && p.error ? '<div class="flg-err" role="alert">' + esc(p.error) + '</div>' : '';
    return '<div class="flg-item flg-item--expr' + (it.hidden ? ' is-hidden' : '') + (this.active === it.id ? ' is-active' : '')
      + '" data-id="' + esc(it.id) + '">'
      + '<span class="flg-idx">' + (n + 1) + '</span>'
      + '<button type="button" class="flg-swatch" data-swatch="' + esc(it.id) + '" style="--c:' + it.colour + '"'
      + ' aria-label="Colour and visibility" title="Colour and visibility"></button>'
      + '<input type="text" class="flg-expr" data-expr="' + esc(it.id) + '" value="' + esc(it.src) + '"'
      + ' placeholder="y = …" spellcheck="false" autocomplete="off" autocapitalize="off"' + (this.kbOpen ? ' inputmode="none"' : '')
      + ' aria-label="Equation ' + (n + 1) + '">'
      + '<span class="flg-math" aria-hidden="true">' + typesetExpr(it.src) + '</span>'
      + '<button type="button" class="flg-x" data-del="' + esc(it.id) + '" aria-label="Remove equation ' + (n + 1) + '">' + ICON.x + '</button>'
      + (function () { const h = typesetExpr(it.src); return '<span class="flg-math-live" aria-hidden="true"' + (isFormatted(h) ? '' : ' hidden') + '>' + h + '</span>'; })()
      + err
      + '</div>';
  };

  Grapher.prototype.valueCols = function (t) { return t.cols.filter((c) => c.role === 'value'); };
  /** Columns that can go on an axis or carry a ± column: typed and calculated. */
  Grapher.prototype.plotCols = function (t) { return t.cols.filter((c) => c.role !== 'unc'); };

  Grapher.prototype.colLabel = function (t, c) {
    if (c.role !== 'unc') return c.name || 'column';
    const of = t.cols.find((v) => v.id === c.of);
    return '± ' + (of ? (of.name || 'column') : '');
  };

  Grapher.prototype.rowHTML = function (t, r, ct) {
    const row = t.rows[r];
    const calc = ct && ct.rows[r];
    return '<tr data-r="' + r + '"><td class="flg-rn">' + (r + 1) + '</td>'
      + t.cols.map((c, ci) => {
        if (c.role === 'calc') {
          // Worked out, not typed: read-only, and skipped by Tab.
          const v = calc ? calc.v[c.id] : NaN, u = calc ? calc.u[c.id] : 0;
          return '<td class="is-calc"><input type="text" class="flg-cell is-calc" data-cell="' + r + ':' + ci + '" readonly tabindex="-1"'
            + ' value="' + esc(calcText(v)) + '" title="' + (u > 0 ? '± ' + esc(fmtCoord(u, 1)) : '') + '"'
            + ' aria-label="' + esc(this.colLabel(t, c)) + ', row ' + (r + 1) + ', calculated"></td>';
        }
        const bad = badCell(row[ci], c);
        return '<td' + (c.role === 'unc' ? ' class="is-unc"' : '') + '>'
          + '<input type="text" inputmode="decimal" class="flg-cell' + (bad ? ' is-bad" aria-invalid="true" title="Not a number, so it is left out of the graph' : '') + '" data-cell="' + r + ':' + ci + '" value="' + esc(row[ci]) + '"'
          + (c.role === 'unc' ? ' placeholder="±"' : '')
          + ' aria-label="' + esc(this.colLabel(t, c)) + ', row ' + (r + 1) + '"></td>';
      }).join('')
      + '<td class="flg-rdel"><button type="button" data-rdel="' + r + '" aria-label="Delete row ' + (r + 1) + '">' + ICON.x + '</button></td></tr>';
  };

  Grapher.prototype.tableHTML = function (t) {
    const values = this.plotCols(t);
    const ct = computeTable(t);
    const head = t.cols.map((c) => {
      const role = c.id === t.xCol ? 'x' : c.id === t.yCol ? 'y' : '';
      if (c.role === 'unc') {
        return '<th class="flg-col is-unc" data-col="' + esc(c.id) + '"><div class="flg-colh">'
          + '<span class="flg-pm" aria-hidden="true">±</span>'
          + '<select class="flg-cof" data-cof="' + esc(c.id) + '" aria-label="Uncertainty for which column">'
          + values.map((v) => '<option value="' + esc(v.id) + '"' + (v.id === c.of ? ' selected' : '') + '>' + esc(v.name || 'column') + '</option>').join('')
          + '</select>'
          + '<button type="button" class="flg-cmenu" data-cmenu="' + esc(c.id) + '" aria-label="Column options">' + ICON.chev + '</button>'
          + '</div><div class="flg-colsub">value or %</div></th>';
      }
      const k = c.role === 'calc' ? ct.calc[c.id] : null;
      return '<th class="flg-col' + (role ? ' is-' + role : '') + (c.role === 'calc' ? ' is-calc' : '') + '" data-col="' + esc(c.id) + '"><div class="flg-colh">'
        + (role ? '<span class="flg-axtag" aria-hidden="true">' + role + '</span>' : '')
        + '<input type="text" class="flg-cname" data-cname="' + esc(c.id) + '" value="' + esc(c.name) + '" placeholder="name" spellcheck="false" aria-label="Column name">'
        + '<button type="button" class="flg-cmenu" data-cmenu="' + esc(c.id) + '" aria-label="Column options">' + ICON.chev + '</button>'
        + '</div><input type="text" class="flg-cunit" data-cunit="' + esc(c.id) + '" value="' + esc(supUnit(c.unit)) + '" placeholder="unit" spellcheck="false" aria-label="Unit">'
        + (c.role === 'calc'
          ? '<div class="flg-calcrow"><span aria-hidden="true">=</span><input type="text" class="flg-cexpr' + (k && k.error ? ' is-bad' : '') + '" data-cexpr="' + esc(c.id) + '"'
            + ' value="' + esc(c.expr) + '" placeholder="' + esc(this.formulaHint(t)) + '" spellcheck="false" autocomplete="off"'
            + ' title="' + esc(k && k.error ? k.error : 'A formula using other columns by name') + '" aria-label="Formula for ' + esc(c.name || 'this column') + '"></div>'
          : '')
        + '</th>';
    }).join('');

    const opt = (sel) => values.map((v) => '<option value="' + esc(v.id) + '"' + (v.id === sel ? ' selected' : '') + '>'
      + esc(v.name || 'column') + '</option>').join('');

    return '<div class="flg-item flg-item--table' + (t.hidden ? ' is-hidden' : '') + '" data-id="' + esc(t.id) + '">'
      + '<div class="flg-tbar">'
      +   '<button type="button" class="flg-swatch" data-swatch="' + esc(t.id) + '" style="--c:' + t.colour + '" aria-label="Colour and visibility" title="Colour and visibility"></button>'
      +   '<input type="text" class="flg-tname" data-tname="' + esc(t.id) + '" value="' + esc(t.name) + '" spellcheck="false" aria-label="Table name">'
      +   '<button type="button" class="flg-ibtn" data-tmenu="' + esc(t.id) + '" aria-label="Table options" title="Table options">' + ICON.more + '</button>'
      +   '<button type="button" class="flg-x" data-del="' + esc(t.id) + '" aria-label="Remove table">' + ICON.x + '</button>'
      + '</div>'
      + '<div class="flg-twrap"><table class="flg-table"><thead><tr><th class="flg-rn"></th>' + head
      +   '<th class="flg-addcol"><button type="button" data-addcol="' + esc(t.id) + '" title="Add a column" aria-label="Add a column">' + ICON.plus + '</button></th>'
      + '</tr></thead><tbody>' + t.rows.map((_, r) => this.rowHTML(t, r, ct)).join('') + '</tbody></table></div>'
      // Until the first reading goes in: a long table need not be typed.
      + (importer() && !t.rows.some((r) => r.some((c) => String(c).trim() !== ''))
        ? '<div class="flg-timport"><span>Long table?</span>'
          + '<button type="button" class="flg-timp" data-imp="image" data-imt="' + esc(t.id) + '">' + ICON.camera + 'Scan a photo</button>'
          + '<button type="button" class="flg-timp" data-imp="file" data-imt="' + esc(t.id) + '">' + ICON.file + 'Open a CSV or Excel file</button></div>'
        : '')
      + '<div class="flg-tfoot">' + this.tfootInner(t, opt) + '</div>'
      + '</div>';
  };

  /** A small line sample in a fit's dash pattern — the key for which curve is which. */
  function dashSample(colour, dash) {
    return '<svg class="flg-dash" viewBox="0 0 22 6" width="22" height="6" aria-hidden="true"><line x1="1" y1="3" x2="21" y2="3" stroke="'
      + colour + '" stroke-width="2.4" stroke-linecap="round"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/></svg>';
  }

  Grapher.prototype.fitName = function (kind) {
    if (kind === 'custom') return 'Custom';
    if (kind === 'auto') return 'Best fit';
    const k = fitKinds().find((f) => f.id === kind);
    return k ? k.name : kind;
  };

  /** The automatic fit's chip says which line it chose — "Best fit: Quadratic"
      — not just "Best fit" (Azfer, 2026-09-30). */
  Grapher.prototype.autoName = function (t) {
    const pts = tablePoints(t);
    const f = pts.length >= 2 ? this.fitsFor(t, pts).find((x) => x.kind === 'auto') : null;
    return f && f.res && f.res.fit ? f.name : 'Best fit';
  };
  Grapher.prototype.syncAutoNames = function () {
    if (!this.host) return;
    this.host.querySelectorAll('[data-autoname]').forEach((el) => {
      const t = this.item(el.getAttribute('data-autoname'));
      if (!t) return;
      const name = this.autoName(t);
      if (el.textContent !== name) el.textContent = name;
    });
  };

  Grapher.prototype.tfootInner = function (t, opt) {
    const values = this.plotCols(t);
    const o = opt || ((sel) => values.map((v) => '<option value="' + esc(v.id) + '"' + (v.id === sel ? ' selected' : '') + '>'
      + esc(v.name || 'column') + '</option>').join(''));
    const colourBtn = (key, colour, dash, label) => '<button type="button" class="flg-lcol" data-lcol="' + esc(key) + '"'
      + ' title="Colour of this line" aria-label="Colour of the ' + esc(label) + '">' + dashSample(colour, dash) + '</button>';
    const chips = (t.fits || []).map((k, i) => '<span class="flg-fchip">'
      + colourBtn('fit:' + k, lineColour(t, 'fit:' + k, t.colour), DASHES[i % DASHES.length], this.fitName(k) + ' fit')
      + '<span' + (k === 'auto' ? ' data-autoname="' + esc(t.id) + '"' : '') + '>' + esc(k === 'auto' ? this.autoName(t) : this.fitName(k)) + '</span>'
      + '<button type="button" data-unfit="' + esc(k) + '" aria-label="Remove the ' + esc(this.fitName(k)) + ' fit" title="Remove">' + ICON.x + '</button></span>').join('');
    return '<label class="flg-axsel"><span>x</span><select data-xcol="' + esc(t.id) + '" aria-label="Column on the x axis">' + o(t.xCol) + '</select></label>'
      + '<label class="flg-axsel"><span>y</span><select data-ycol="' + esc(t.id) + '" aria-label="Column on the y axis">' + o(t.yCol) + '</select></label>'
      + '<div class="flg-fitrow">' + chips
      +   '<button type="button" class="flg-chip flg-chip--add" data-fits="' + esc(t.id) + '" aria-label="Lines of best fit" title="Choose lines of best fit">'
      +   ICON.plus + '<span>fit</span></button>'
      +   (this.kind === 'functions'
            ? '<button type="button" class="flg-chip flg-chip--add" data-regadd="' + esc(t.id) + '" title="Add a regression row — y1 ~ m x1 + b and the rest, written for you">'
              + ICON.plus + '<span>regression</span></button>'
            : '')
      + '</div>'
      + '<div class="flg-fitrow">' + (t.manuals || []).map((mn, i) => '<span class="flg-fchip flg-fchip--manual">'
      +     '<button type="button" class="flg-lcol" data-lcol="man:' + i + '" title="Colour of this line" aria-label="Colour of ' + esc(manualName(t, i).toLowerCase()) + '">'
      +       '<i class="flg-mdot" style="border-color:' + manualColour(t, mn) + '"></i></button><span>' + esc(manualName(t, i)) + '</span>'
      +     '<button type="button" data-unmanual="' + i + '" aria-label="Remove ' + esc(manualName(t, i).toLowerCase()) + '" title="Remove">' + ICON.x + '</button></span>').join('')
      +   ((t.manuals || []).length < MAX_MANUAL
            ? '<button type="button" class="flg-chip flg-chip--add" data-manual="' + esc(t.id) + '" title="A line you drag into place yourself — add several to bracket your readings">'
              + ICON.plus + '<span>manual line</span></button>'
            : '')
      + '</div>'
      + '<div class="flg-fitrow">'
      + '<button type="button" class="flg-chip' + (t.minmax ? ' is-on' : '') + '" data-minmax="' + esc(t.id) + '" aria-pressed="' + t.minmax + '"'
      +   ' title="Steepest and shallowest lines through the error bars">max/min</button>'
      + (this.kind === 'data'
          ? '<button type="button" class="flg-chip' + (t.weighted ? ' is-on' : '') + '" data-weighted="' + esc(t.id) + '" aria-pressed="' + !!t.weighted + '"'
            + ' title="Weight the lines of best fit by each reading\'s error bars — precise readings pull the line harder">weight by error bars</button>'
          : '')
      + (t.minmax
          ? '<span class="flg-fchip flg-fchip--mm">' + colourBtn('mm:steep', lineColour(t, 'mm:steep', STEEP), '7 5', 'steepest line') + '<span>Steepest</span></span>'
            + '<span class="flg-fchip flg-fchip--mm">' + colourBtn('mm:shallow', lineColour(t, 'mm:shallow', SHALLOW), '7 5', 'shallowest line') + '<span>Shallowest</span></span>'
          : '')
      + '</div>';
  };

  Grapher.prototype.renderTfoot = function (t) {
    const el = this.root.querySelector('.flg-item[data-id="' + CSS.escape(t.id) + '"] .flg-tfoot');
    if (el) el.innerHTML = this.tfootInner(t);
  };

  /** The fit picker: every kind, each switched on or off on its own. */
  Grapher.prototype.fitsPop = function (t, anchor) {
    const self = this;
    const on = (k) => (t.fits || []).indexOf(k) >= 0;
    const html = '<div class="flg-fitpop"><div class="flg-fitpop-h">Lines of best fit</div>'
      + '<label class="flg-fitopt flg-fitopt--auto"><input type="checkbox" data-fk="auto"' + (on('auto') ? ' checked' : '') + '>'
      + '<span><b>Best fit (automatic)</b><small>tries every type, picks the best</small></span></label>'
      + fitKinds().map((k) => '<label class="flg-fitopt"><input type="checkbox" data-fk="' + k.id + '"' + (on(k.id) ? ' checked' : '') + '>'
        + '<span><b>' + esc(k.name) + '</b><small>' + esc(k.hint) + '</small></span></label>').join('')
      + '<label class="flg-fitopt"><input type="checkbox" data-fk="custom"' + (on('custom') ? ' checked' : '') + '>'
      + '<span><b>Your own formula</b><small>letters are fitted — x is x</small></span></label>'
      + '<input type="text" class="flg-fitcustom" data-fcustom value="' + esc(t.custom ? t.custom.expr : '') + '" placeholder="A*sin(B*x) + C" spellcheck="false" aria-label="Formula to fit">'
      + '</div>';
    const changed = () => {
      self.touch();
      self.renderTfoot(t);
      self._resHTML = null;
      self.draw();
    };
    openPop(anchor, html, (el) => {
      el.addEventListener('change', (e) => {
        const k = e.target.dataset && e.target.dataset.fk;
        if (!k) return;
        const list = (t.fits || []).filter((f) => f !== k);
        if (e.target.checked) list.push(k);
        t.fits = list;
        if (k === 'custom' && e.target.checked) el.querySelector('[data-fcustom]').focus();
        changed();
      });
      el.addEventListener('input', (e) => {
        if (!e.target.dataset || e.target.dataset.fcustom == null) return;
        const v = e.target.value.slice(0, 200);
        t.custom = v.trim() ? { expr: v } : null;
        // Typing a formula is asking for it to be fitted.
        if (v.trim() && (t.fits || []).indexOf('custom') < 0) {
          t.fits = (t.fits || []).concat(['custom']);
          const box = el.querySelector('[data-fk="custom"]');
          if (box) box.checked = true;
        }
        changed();
      });
    });
  };

  Grapher.prototype.itemHTML = function (it, n) {
    return it.type === 'table' ? this.tableHTML(it) : this.exprHTML(it, n);
  };

  Grapher.prototype.renderItems = function () {
    const box = this.$('Items');
    if (!box) return;
    let e = 0;
    box.innerHTML = this.doc.items.map((it) => this.itemHTML(it, it.type === 'expr' ? e++ : 0)).join('');
    this.mountMath();
  };

  Grapher.prototype.rerenderItem = function (id) {
    const el = this.root.querySelector('.flg-item[data-id="' + CSS.escape(id) + '"]');
    const it = this.item(id);
    if (!el || !it) { this.renderItems(); return; }
    const n = this.doc.items.filter((i) => i.type === 'expr').indexOf(it);
    el.outerHTML = this.itemHTML(it, Math.max(0, n));
    this.mountMath();
  };

  /* ── Typing like Desmos ──────────────────────────────────────────────
     Each equation row gets a maths field (flux-mathfield.js, MathQuill) in
     place of its text box, so an exponent rises the moment ^ is typed. The
     text box stays in the row, hidden, as the source of truth: every edit is
     translated into it and sent through its input event, so reading, saving,
     undo and the error messages see exactly what they always did. If the
     maths field cannot load, the text box and its typeset copy stay as they
     were. */
  Grapher.prototype.mountMath = function () {
    const MF = window.FluxMathField;
    if (!MF || !this.root) return;
    if (!MF.ready()) {
      if (!this._mathWait) {
        this._mathWait = MF.load().then((ok) => {
          this._mathWait = null;
          if (ok && this.root && this.root.isConnected) this.mountMath();
        });
      }
      return;
    }
    this.root.querySelectorAll('.flg-item--expr:not(.has-mq)').forEach((row) => this.mountRowMath(row));
  };

  Grapher.prototype.mountRowMath = function (row) {
    const MF = window.FluxMathField;
    const id = row.dataset.id;
    const input = row.querySelector('.flg-expr');
    const it = this.item(id);
    if (!input || !it) return;
    /* Typing in the middle of the text box when the field arrives: the field
       can only put the cursor at the end, so it waits until they leave. */
    if (document.activeElement === input && input.selectionEnd < input.value.length) {
      if (!input._mathLater) {
        input._mathLater = true;
        input.addEventListener('blur', () => { input._mathLater = false; if (row.isConnected) this.mountRowMath(row); }, { once: true });
      }
      return;
    }
    const host = document.createElement('span');
    host.className = 'flg-mq';
    input.after(host);
    const self = this;
    const mf = MF.create(host, {
      edit: (latex) => self.mathEdited(id, latex),
      enter: () => self.exprEnter(id),
      up: () => self.focusExprStep(id, -1),
      down: () => self.focusExprStep(id, 1),
      deleteOut: () => self.deleteEmptyExpr(id),
    });
    if (!mf) { host.remove(); return; }
    MF.set(mf, it.tex && MF.toPlain(it.tex) === it.src ? it.tex : MF.toLatex(it.src));
    input._mf = mf;
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    const ta = host.querySelector('textarea');
    if (ta) {
      ta.setAttribute('aria-label', input.getAttribute('aria-label') || 'Equation');
      if (this.kbOpen) ta.setAttribute('inputmode', 'none');
    }
    row.classList.add('has-mq');
    // Typing in the text box when the field arrived: carry on in the field.
    if (document.activeElement === input) { mf.focus(); mf.moveToRightEnd(); }
  };

  /** The maths field changed: put its plain reading in the text box. */
  Grapher.prototype.mathEdited = function (id, latex) {
    const it = this.item(id);
    const input = this.root && this.root.querySelector('[data-expr="' + CSS.escape(id) + '"]');
    if (!it || !input) return;
    const plain = window.FluxMathField.toPlain(latex);
    if (input.value === plain) return;
    it.tex = latex;
    input.value = plain;
    input._fromMath = true;
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { input._fromMath = false; }
  };

  /** Put the cursor in an equation: its maths field, or its text box without one. */
  Grapher.prototype.focusExpr = function (id) {
    const inp = this.root && this.root.querySelector('[data-expr="' + CSS.escape(id) + '"]');
    if (!inp) return false;
    if (inp._mf) { inp._mf.focus(); inp._mf.moveToRightEnd(); } else inp.focus();
    return true;
  };

  /** Enter: on to the next equation, or a new one after the last. */
  Grapher.prototype.exprEnter = function (id) {
    const i = this.doc.items.findIndex((x) => x.id === id);
    const nxt = this.doc.items.slice(i + 1).find((x) => x.type === 'expr');
    if (nxt) this.focusExpr(nxt.id);
    else this.addItem('expr');
  };

  /** ↑ from the top line or ↓ from the bottom one moves between equations, as in Desmos. */
  Grapher.prototype.focusExprStep = function (id, dir) {
    const exprs = this.doc.items.filter((x) => x.type === 'expr');
    const to = exprs[exprs.findIndex((x) => x.id === id) + dir];
    if (to) this.focusExpr(to.id);
  };

  /** Backspace in an empty equation removes it and goes back to the one above. */
  Grapher.prototype.deleteEmptyExpr = function (id) {
    const it = this.item(id);
    const exprs = this.doc.items.filter((x) => x.type === 'expr');
    if (!it || String(it.src || '').trim() || exprs.length < 2) return;
    const k = exprs.indexOf(it);
    const back = exprs[k - 1] || exprs[k + 1];
    this.removeItem(id);
    if (back) this.focusExpr(back.id);
  };

  Grapher.prototype.renderParams = function () {
    const box = this.$('Params');
    if (!box) return;
    const keys = Object.keys(this.doc.params).sort();
    box.innerHTML = keys.map((k) => {
      const p = this.doc.params[k];
      return '<div class="flg-param" data-p="' + k + '">'
        + '<span class="flg-pname">' + k + '</span>'
        + '<input type="range" class="flg-prange" data-prange="' + k + '" min="' + p.min + '" max="' + p.max + '" step="' + p.step + '" value="' + p.v + '" aria-label="Slider ' + k + '">'
        + '<input type="text" inputmode="decimal" class="flg-pval" data-pval="' + k + '" value="' + fmtCoord(p.v, 1).replace('−', '-') + '" aria-label="Value of ' + k + '">'
        + '<button type="button" class="flg-pplay" data-pplay="' + k + '" aria-label="Animate ' + k + '" title="Animate">'
        + (this._play && this._play.k === k ? ICON.pause : ICON.play) + '</button>'
        + '</div>';
    }).join('');
    box.hidden = !keys.length;
  };

  Grapher.prototype.showExprError = function (id) {
    const el = this.root.querySelector('.flg-item[data-id="' + CSS.escape(id) + '"]');
    const it = this.item(id);
    if (!el || !it) return;
    const old = el.querySelector('.flg-err');
    if (old) old.remove();
    const p = this.parsed(it);
    if (p && p.error && it.src.trim()) {
      const d = document.createElement('div');
      d.className = 'flg-err';
      d.setAttribute('role', 'alert');
      d.textContent = p.error;
      el.appendChild(d);
    }
  };

  /** A slider under "a = 4", spanning a sensible range around the value. */
  function defSliderHTML(it, name, v) {
    const mag = Math.max(10, Math.pow(10, Math.ceil(Math.log10(Math.abs(v) + 1e-9))));
    return '<div class="flg-inslider"><span>' + esc(fmtCoord(-mag, 1)) + '</span>'
      + '<input type="range" class="flg-prange" data-defslider="' + esc(it.id) + '" min="' + (-mag) + '" max="' + mag
      + '" step="' + (mag / 100) + '" value="' + v + '" aria-label="Slider for ' + esc(name) + '">'
      + '<span>' + esc(fmtCoord(mag, 1)) + '</span></div>';
  }

  /** Under each row, what it works out to: "= 5", a slider, or a regression's fitted numbers. */
  Grapher.prototype.paintRowInfo = function () {
    this.doc.items.forEach((it) => {
      if (it.type !== 'expr') return;
      const el = this.root.querySelector('.flg-item[data-id="' + CSS.escape(it.id) + '"]');
      if (!el) return;
      const p = this.parsed(it);
      let html = '';
      if (p && !p.error) {
        if (p.kind === 'value') {
          const v = p.value(0);
          html = '<span class="flg-eqv">= ' + esc(Number.isFinite(v) ? fmtCoord(v, 1) : 'undefined') + '</span>';
        } else if (p.kind === 'def') {
          html = p.literal != null && Number.isFinite(p.literal)
            ? defSliderHTML(it, p.name, p.literal)
            : '<span class="flg-eqv">= ' + esc(fmtCoord(this.scope[p.name], 1)) + '</span>';
        } else if (p.kind === 'regression') {
          const fit = this.regressionOf(it);
          const toggles = '<div class="flg-rtog">'
            + '<button type="button" class="flg-chip' + (it.showResiduals ? ' is-on' : '') + '" data-rres aria-pressed="' + !!it.showResiduals + '"'
            + ' title="Plot each point\'s residual (how far it sits from the curve)">residuals</button>'
            + '<button type="button" class="flg-chip' + (it.logMode ? ' is-on' : '') + '" data-rlog aria-pressed="' + !!it.logMode + '"'
            + ' title="Fit ln(y) instead of y, as Desmos\'s log mode does — better for exponentials and power laws">log mode</button></div>';
          if (fit && fit.error) html = '<span class="flg-rinfo is-bad">' + esc(fit.error) + '</span>' + toggles;
          else if (fit) {
            const eq = fittedEquation(p, fit);
            const stats = [['R²', fmt(fit.r2)]];
            if (fit.r != null) stats.push(['r', fmt(fit.r)]);
            stats.push(['RMSE', fmt(fit.rmse)], ['n', String(fit.n)]);
            html = (eq ? '<div class="flg-reqn">' + (typesetExpr(eq) || esc(eq)) + '</div>' : '')
              + '<div class="flg-rinfo">' + fit.params.map((pp) => '<span><i>' + esc(pp.name) + '</i> = '
              + esc(pp.u ? fmtWithU(pp.value, pp.u) : fmt(pp.value)) + '</span>').join('') + '</div>'
              + '<div class="flg-rinfo flg-rstats">' + stats.map((q) => '<span><i>' + esc(q[0]) + '</i> = ' + esc(q[1]) + '</span>').join('')
              + (fit.log ? '<span class="flg-rnote">in log space</span>' : '') + '</div>'
              + toggles;
          }
        } else if (p.kind === 'list') {
          html = '<span class="flg-eqv">' + p.values.length + ' number' + (p.values.length === 1 ? '' : 's') + '</span>';
        } else if (p.kind === 'series') {
          const n = this.seriesPairs(p.xName, p.yName).length;
          html = '<span class="flg-eqv">' + n + ' point' + (n === 1 ? '' : 's') + '</span>';
        }
      }
      let box = el.querySelector('.flg-info');
      if (!html) { if (box) box.remove(); return; }
      if (!box) {
        box = document.createElement('div');
        box.className = 'flg-info';
        el.appendChild(box);
      }
      if (box.dataset.html === html) return;
      // Never rebuild a slider under the pointer that is dragging it.
      if (document.activeElement && box.contains(document.activeElement) && document.activeElement.type === 'range') return;
      box.dataset.html = html;
      box.innerHTML = html;
    });
  };

  Grapher.prototype.setActive = function (id) {
    if (this.active === id) return;
    this.active = id;
    this.root.querySelectorAll('.flg-item--expr').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.id === id);
    });
    this.draw();
  };

  /* ── Editing ────────────────────────────────────────────────────────── */

  Grapher.prototype.item = function (id) { return this.doc.items.find((i) => i.id === id) || null; };
  Grapher.prototype.itemOf = function (el) {
    const box = el && el.closest ? el.closest('.flg-item') : null;
    return box ? this.item(box.dataset.id) : null;
  };

  Grapher.prototype.addItem = function (type) {
    const n = this.doc.items.filter((i) => i.type === type).length;
    const colourIdx = this.doc.items.length;
    const it = type === 'table' ? blankTable(n, this.kind) : blankExpr(colourIdx, '');
    if (type === 'table') it.colour = PALETTE[colourIdx % PALETTE.length];
    this.doc.items.push(it);
    this.touch();
    this.renderItems();
    this.draw();
    const sel = type === 'table' ? '.flg-item[data-id="' + CSS.escape(it.id) + '"] .flg-cell' : '[data-expr="' + CSS.escape(it.id) + '"]';
    const f = this.root.querySelector(sel);
    if (f) {
      if (f._mf) this.focusExpr(it.id); else f.focus();
      (f.closest('.flg-item') || f).scrollIntoView({ block: 'nearest' });
    }
  };

  Grapher.prototype.removeItem = function (id) {
    const i = this.doc.items.findIndex((x) => x.id === id);
    if (i < 0) return;
    const it = this.doc.items[i];
    if (it.type === 'table' && it.rows.some((r) => r.some((c) => String(c).trim() !== ''))
      && !window.confirm('Remove "' + (it.name || 'this table') + '" and its readings?')) return;
    this.doc.items.splice(i, 1);
    this.cache.delete(id);
    if (this.active === id) this.active = null;
    this.pins = this.pins.filter((p) => p.item !== id);
    if (!this.doc.items.length) this.doc.items.push(this.kind === 'data' ? blankTable(0, 'data') : blankExpr(0, ''));
    if (this.syncParams()) this.renderParams();
    this.touch();
    this.renderItems();
    this.draw();
  };

  /** A name no other column has, and that a formula can refer to (no spaces). */
  Grapher.prototype.freshName = function (t, stem) {
    let n = 1;
    while (t.cols.some((c) => c.name === stem + n)) n++;
    return stem + n;
  };

  /** Placeholder for a formula box, built from this table's own column names. */
  Grapher.prototype.formulaHint = function (t) {
    const named = this.valueCols(t).map((c) => c.name).filter((n) => NAME_OK.test(n));
    if (named.length >= 2) return named[1] + ' / ' + named[0];
    return named.length ? named[0] + '^2' : 'x^2';
  };

  Grapher.prototype.addColumn = function (t, role, ofId) {
    if (t.cols.length >= 12) { toast('A table can have up to 12 columns.', 'warning'); return; }
    const values = this.plotCols(t);
    const col = { id: newId(), name: '', unit: '', role: role };
    if (role === 'unc') {
      const bare = [t.yCol, t.xCol].concat(values.map((v) => v.id))
        .find((id) => !t.cols.some((c) => c.role === 'unc' && c.of === id));
      col.of = ofId || bare || t.yCol;
      // Beside the column it belongs to, the way it is written in a lab book.
      const at = t.cols.findIndex((c) => c.id === col.of);
      t.cols.splice(at + 1, 0, col);
      t.rows.forEach((r) => r.splice(at + 1, 0, ''));
    } else {
      // Named so a formula can use it straight away: c3, not "col 3".
      col.name = this.freshName(t, role === 'calc' ? 'f' : 'c');
      if (role === 'calc') col.expr = '';
      t.cols.push(col);
      t.rows.forEach((r) => r.push(''));
    }
    this.touch();
    this.rerenderItem(t.id);
    this.draw();
    const idx = t.cols.indexOf(col);
    const target = role === 'unc'
      ? this.root.querySelector('.flg-item[data-id="' + CSS.escape(t.id) + '"] [data-cell="0:' + idx + '"]')
      : role === 'calc'
        ? this.root.querySelector('[data-cexpr="' + CSS.escape(col.id) + '"]')
        : this.root.querySelector('[data-cname="' + CSS.escape(col.id) + '"]');
    if (target) { target.focus(); if (target.select) target.select(); }
  };

  Grapher.prototype.removeColumn = function (t, colId) {
    const idx = t.cols.findIndex((c) => c.id === colId);
    if (idx < 0) return;
    const col = t.cols[idx];
    if (col.role === 'value' && this.valueCols(t).length <= 1) { toast('A table needs at least one value column.', 'warning'); return; }
    const doomed = [idx];
    if (col.role !== 'unc') {
      t.cols.forEach((c, i) => { if (c.role === 'unc' && c.of === colId) doomed.push(i); });
    }
    doomed.sort((a, b) => b - a).forEach((i) => {
      t.cols.splice(i, 1);
      t.rows.forEach((r) => r.splice(i, 1));
    });
    const values = this.plotCols(t);
    if (!values.some((v) => v.id === t.xCol)) t.xCol = values[0].id;
    if (!values.some((v) => v.id === t.yCol)) t.yCol = (values[1] || values[0]).id;
    this.touch();
    this.rerenderItem(t.id);
    this.draw();
  };

  /** Fill an uncertainty column: one number for every row, or a percentage. */
  Grapher.prototype.fillColumn = function (t, colId, anchor) {
    const self = this;
    openPop(anchor, '<form class="flg-fill"><label>Same ± for every row'
      + '<input type="text" inputmode="decimal" placeholder="0.5 or 2%" aria-label="Uncertainty for every row"></label>'
      + '<button type="submit" class="flg-btn">Fill</button></form>', (el) => {
      const inp = el.querySelector('input');
      inp.focus();
      el.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = inp.value.trim();
        if (!v || (!/%\s*$/.test(v) && !Number.isFinite(num(v)))) { inp.focus(); return; }
        const idx = t.cols.findIndex((c) => c.id === colId);
        t.rows.forEach((r) => { r[idx] = v; });
        closePop();
        self.touch();
        self.rerenderItem(t.id);
        self.draw();
      });
    });
  };

  /**
   * Text pasted from a spreadsheet as { grid, heads }: rows of cells, and the
   * heading row if there was one. An empty cell keeps its place — a missing
   * reading in the middle of a row used to be dropped, sliding every later
   * reading into the wrong column. The separator is sniffed the way a CSV
   * import does it, so "0,5;1,2" is two decimals and not four numbers.
   */
  function pastedGrid(text) {
    const I = window.FluxGrapherImport;
    const src = String(text).replace(/\r/g, '');
    const rows = I && I.parseCSV ? I.parseCSV(src)
      : src.split('\n').map((l) => l.split(/\t|,|;|\s+/));
    const decimalComma = !!(I && I.sniffDelimiter && I.sniffDelimiter(src) === ';' && /\d,\d/.test(src));
    const grid = [];
    let heads = null;
    rows.forEach((row) => {
      const cells = row.map((c) => String(c).trim());
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (!cells.length) return;
      // A header row pasted with the data would otherwise become blank readings.
      if (!cells.some((c) => Number.isFinite(num(c.replace(/%$/, ''))))) {
        if (!grid.length && !heads) heads = cells;
        return;
      }
      grid.push(I && I.cleanNumber ? cells.map((c) => (c === '' ? '' : I.cleanNumber(c, decimalComma))) : cells);
    });
    // Every row as wide as the widest, so a blank at the end of a row clears that cell too.
    const width = grid.reduce((m, r) => Math.max(m, r.length), 0);
    grid.forEach((r) => { while (r.length < width) r.push(''); });
    return { grid: grid, heads: heads };
  }

  /** A pasted block lands across columns and rows, adding either as needed. */
  Grapher.prototype.pasteBlock = function (t, text, r0, c0) {
    const p = pastedGrid(text);
    const ok = this.fillGrid(t, p.grid, r0, c0);
    /* Headings pasted at the top of a table name its columns — "Time (s)"
       becomes Time, in s — unless they have been named already. */
    const I = window.FluxGrapherImport;
    if (ok && p.heads && r0 === 0 && I && I.splitHeading) {
      const slots = t.cols.map((c, i) => (i >= c0 && c.role !== 'calc' ? i : -1)).filter((i) => i >= 0);
      p.heads.forEach((h, j) => {
        const col = t.cols[slots[j]];
        // Only the placeholder names: x and y, and the c1, c2 a paste adds. A
        // Functions table's x1 and y1 stay, since a regression row refers to them.
        if (!col || !h || col.role !== 'value' || !/^([xy]|c\d+)$/.test(col.name || 'c1')) return;
        const hd = I.splitHeading(h);
        if (!hd.name || t.cols.some((o) => o !== col && o.name === hd.name)) return;
        col.name = hd.name;
        if (hd.unit && !col.unit) col.unit = hd.unit;
      });
      this.touch();
      this.rerenderItem(t.id);
      this.draw();
    }
    return ok;
  };

  /** Rows of cells written into a table from row r0, typed columns only. */
  Grapher.prototype.fillGrid = function (t, grid, r0, c0) {
    if (!grid.length) return false;
    const width = Math.max.apply(null, grid.map((g) => g.length));
    /* Pasted values go into typed columns only — a calculated column is
       stepped over, not overwritten — adding columns at the end as needed. */
    const slots = () => t.cols.map((c, i) => (i >= c0 && c.role !== 'calc' ? i : -1)).filter((i) => i >= 0);
    while (slots().length < width && t.cols.length < 12) {
      t.cols.push({ id: newId(), name: this.freshName(t, 'c'), unit: '', role: 'value' });
      t.rows.forEach((r) => r.push(''));
    }
    const target = slots();
    grid.forEach((cells, i) => {
      const r = r0 + i;
      while (t.rows.length <= r) t.rows.push(t.cols.map(() => ''));
      cells.forEach((v, j) => { if (j < target.length) t.rows[r][target[j]] = v.slice(0, 40); });
    });
    const last = t.rows[t.rows.length - 1];
    if (last.some((c) => String(c).trim() !== '')) t.rows.push(t.cols.map(() => ''));
    this.touch();
    this.rerenderItem(t.id);
    this.draw();
    return true;
  };

  /** Refill a table's calculated cells in place, without disturbing focus. */
  Grapher.prototype.refreshCalc = function (t) {
    if (!t.cols.some((c) => c.role === 'calc')) return;
    const box = this.root.querySelector('.flg-item[data-id="' + CSS.escape(t.id) + '"]');
    if (!box) return;
    const ct = computeTable(t);
    t.cols.forEach((c, ci) => {
      if (c.role !== 'calc') return;
      const k = ct.calc[c.id];
      const ex = box.querySelector('[data-cexpr="' + CSS.escape(c.id) + '"]');
      if (ex) {
        ex.classList.toggle('is-bad', !!(k && k.error));
        ex.title = k && k.error ? k.error : 'A formula using other columns by name';
      }
      ct.rows.forEach((row, r) => {
        const inp = box.querySelector('[data-cell="' + r + ':' + ci + '"]');
        if (!inp) return;
        inp.value = calcText(row.v[c.id]);
        inp.title = row.u[c.id] > 0 ? '± ' + fmtCoord(row.u[c.id], 1) : '';
      });
    });
  };

  Grapher.prototype.swatchPop = function (it, anchor) {
    const self = this;
    const html = '<div class="flg-swpop">'
      + '<div class="flg-swrow">' + PALETTE.map((c) => '<button type="button" class="flg-swdot' + (c === it.colour ? ' is-on' : '')
        + '" data-c="' + c + '" style="--c:' + c + '" aria-label="Colour ' + c + '"></button>').join('')
      + '<label class="flg-swcustom" title="Any colour"><input type="color" value="' + it.colour + '" aria-label="Any colour"></label></div>'
      + '<div class="flg-swopts">'
      + '<button type="button" class="flg-swopt" data-vis>' + (it.hidden ? ICON.eyeOff : ICON.eye) + '<span>' + (it.hidden ? 'Hidden' : 'Shown') + '</span></button>'
      + (it.type === 'expr' ? '<button type="button" class="flg-swopt" data-dash><span class="flg-dashprev' + (it.dash ? ' is-dash' : '') + '" style="--c:' + it.colour + '"></span><span>' + (it.dash ? 'Dashed' : 'Solid') + '</span></button>' : '')
      + '</div></div>';
    const apply = () => {
      self.touch();
      self.rerenderItem(it.id);
      self.draw();
    };
    openPop(anchor, html, (el) => {
      el.addEventListener('click', (e) => {
        const dot = e.target.closest('[data-c]');
        if (dot) { it.colour = dot.dataset.c; closePop(); apply(); return; }
        if (e.target.closest('[data-vis]')) { it.hidden = !it.hidden; closePop(); apply(); return; }
        if (e.target.closest('[data-dash]')) { it.dash = !it.dash; closePop(); apply(); }
      });
      el.querySelector('input[type=color]').addEventListener('input', (e) => {
        if (HEX.test(e.target.value)) {
          it.colour = e.target.value;
          const sw = self.root.querySelector('[data-swatch="' + CSS.escape(it.id) + '"]');
          if (sw) sw.style.setProperty('--c', it.colour);
          self.touch();
          self.draw();
        }
      });
    });
  };

  /** Colour for one line of a table: a fit, a manual line, or max/min. */
  Grapher.prototype.lineColourPop = function (t, key, anchor) {
    const self = this;
    const man = /^man:(\d+)$/.exec(key);
    const mn = man ? (t.manuals || [])[+man[1]] : null;
    if (man && !mn) return;
    const fallback = key === 'mm:steep' ? STEEP : key === 'mm:shallow' ? SHALLOW : t.colour;
    const now = man ? manualColour(t, mn) : lineColour(t, key, fallback);
    const set = (c) => {
      if (man) { if (c) mn.colour = c; else delete mn.colour; }
      else {
        if (!t.lineColours || typeof t.lineColours !== 'object') t.lineColours = {};
        if (c) t.lineColours[key] = c; else delete t.lineColours[key];
      }
      self.touch();
      self.renderTfoot(t);
      self._resHTML = null;
      self.draw();
    };
    const html = '<div class="flg-swpop">'
      + '<div class="flg-swrow">' + PALETTE.concat([STEEP]).filter((c, i, a) => a.indexOf(c) === i).map((c) => '<button type="button" class="flg-swdot' + (c === now ? ' is-on' : '')
        + '" data-c="' + c + '" style="--c:' + c + '" aria-label="Colour ' + c + '"></button>').join('')
      + '<label class="flg-swcustom" title="Any colour"><input type="color" value="' + now + '" aria-label="Any colour"></label></div>'
      + '<div class="flg-swopts"><button type="button" class="flg-swopt" data-reset><span class="flg-dashprev" style="--c:' + fallback + '"></span>'
      + '<span>' + (key.indexOf('mm:') === 0 ? 'Default colour' : 'Same as the table') + '</span></button></div></div>';
    openPop(anchor, html, (el) => {
      el.addEventListener('click', (e) => {
        const dot = e.target.closest('[data-c]');
        if (dot) { closePop(); set(dot.dataset.c); return; }
        if (e.target.closest('[data-reset]')) { closePop(); set(null); }
      });
      el.querySelector('input[type=color]').addEventListener('change', (e) => {
        if (HEX.test(e.target.value)) { closePop(); set(e.target.value); }
      });
    });
  };

  Grapher.prototype.wire = function () {
    const self = this, root = this.root;

    const kb = this.$('Kb');
    if (kb) {
      kb.addEventListener('pointerdown', (e) => {
        const k = e.target.closest('[data-key]');
        if (!k) return;
        e.preventDefault();          // keep the cursor where it is in the equation
        self.kbPress(k.dataset.key);
        k.classList.add('is-down');
        setTimeout(() => k.classList.remove('is-down'), 130);
      });
      // Enter or Space on a focused key arrives as a click with no pointer behind it.
      kb.addEventListener('click', (e) => {
        if (e.detail !== 0) return;
        const k = e.target.closest('[data-key]');
        if (k) self.kbPress(k.dataset.key);
      });
    }

    root.addEventListener('input', (e) => {
      const t = e.target, d = t.dataset || {};
      if (d.expr) {
        const it = self.item(d.expr);
        if (!it) return;
        it.src = t.value;
        // Text from anywhere but the maths field (a paste, a test, the old
        // keypad path) is shown in the field too.
        if (!t._fromMath) {
          delete it.tex;
          if (t._mf) window.FluxMathField.set(t._mf, window.FluxMathField.toLatex(it.src));
        }
        const row = t.closest('.flg-item');
        if (row && !row.classList.contains('has-mq')) {
          const h = typesetExpr(t.value);
          const m = row.querySelector('.flg-math');
          const live = row.querySelector('.flg-math-live');
          if (m) m.innerHTML = h;
          if (live) { live.innerHTML = h; live.hidden = !isFormatted(h); }
        }
        self.pins = self.pins.filter((p) => p.item !== it.id);
        if (self.syncParams()) self.renderParams();
        self.showExprError(it.id);
        self.touch();
        self.draw();
      } else if (d.cell) {
        const tb = self.itemOf(t);
        if (!tb) return;
        const parts = d.cell.split(':');
        const r = +parts[0], c = +parts[1];
        if (!tb.rows[r]) return;
        if (tb.cols[c] && tb.cols[c].role === 'calc') return;
        tb.rows[r][c] = t.value;
        // A cell that is not a number is left out of the graph, so say so.
        const wrong = badCell(t.value, tb.cols[c]);
        t.classList.toggle('is-bad', wrong);
        if (wrong) { t.setAttribute('aria-invalid', 'true'); t.title = 'Not a number, so it is left out of the graph'; }
        else { t.removeAttribute('aria-invalid'); t.removeAttribute('title'); }
        // The offer to scan or open a file is for an empty table.
        if (t.value.trim() !== '') {
          const offer = t.closest('.flg-item') && t.closest('.flg-item').querySelector('.flg-timport');
          if (offer) offer.remove();
        }
        // Always a spare row at the bottom, so the next reading has somewhere to go.
        if (r === tb.rows.length - 1 && t.value.trim() !== '' && tb.rows.length < 2000) {
          tb.rows.push(tb.cols.map(() => ''));
          const body = t.closest('tbody');
          if (body) body.insertAdjacentHTML('beforeend', self.rowHTML(tb, tb.rows.length - 1));
        }
        self.refreshCalc(tb);
        self.touch();
        self.draw();
      } else if (d.cexpr) {
        const tb = self.itemOf(t);
        const col = tb && tb.cols.find((c) => c.id === d.cexpr);
        if (!col) return;
        col.expr = t.value.slice(0, 200);
        self.refreshCalc(tb);
        self.touch();
        self.draw();
      } else if (d.tname) {
        const tb = self.item(d.tname);
        if (tb) { tb.name = t.value.slice(0, 60); self.touch(); self.draw(); }
      } else if (d.cname || d.cunit) {
        const tb = self.itemOf(t);
        const col = tb && tb.cols.find((c) => c.id === (d.cname || d.cunit));
        if (!col) return;
        if (d.cname) {
          col.name = t.value.slice(0, 40);
          // The x / y pickers and the ± headers name this column too.
          const box = t.closest('.flg-item');
          box.querySelectorAll('option[value="' + CSS.escape(col.id) + '"]').forEach((o) => { o.textContent = col.name || 'column'; });
        } else {
          liveSupUnit(t, e);
          col.unit = t.value.slice(0, 20);
        }
        // Renaming a column changes what the formulas that use it can see.
        if (d.cname) self.refreshCalc(tb);
        self.touch();
        self.draw();
      } else if (d.defslider) {
        const it = self.item(d.defslider);
        const m = it && DEF_RE.exec(it.src || '');
        if (!m) return;
        const step = parseFloat(t.step) || 0.1;
        const dp = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
        const v = Number(parseFloat(t.value).toFixed(Math.min(dp, 8)));
        it.src = m[1] + '=' + v;
        const box = root.querySelector('[data-expr="' + CSS.escape(it.id) + '"]');
        if (box && box !== document.activeElement) box.value = it.src;
        if (box && box._mf && !box._mf.el().contains(document.activeElement)) {
          delete it.tex;
          window.FluxMathField.set(box._mf, window.FluxMathField.toLatex(it.src));
        }
        self.touch();
        self.draw();
      } else if (d.prange || d.pval) {
        const k = d.prange || d.pval;
        const p = self.doc.params[k];
        if (!p) return;
        const v = d.prange ? parseFloat(t.value) : num(t.value);
        if (!Number.isFinite(v)) return;
        if (d.pval && (v < p.min || v > p.max)) {
          const reach = Math.pow(10, Math.ceil(Math.log10(Math.abs(v) + 1e-9)));
          p.min = Math.min(p.min, -reach); p.max = Math.max(p.max, reach);
          const range = root.querySelector('[data-prange="' + k + '"]');
          if (range) { range.min = p.min; range.max = p.max; }
        }
        p.v = v;
        self.scope[k] = v;
        const other = d.prange ? root.querySelector('[data-pval="' + k + '"]') : root.querySelector('[data-prange="' + k + '"]');
        if (other && other !== document.activeElement) other.value = d.prange ? fmtCoord(v, 1).replace('−', '-') : v;
        self.touch();
        self.draw();
      }
    });

    root.addEventListener('change', (e) => {
      const t = e.target, d = t.dataset || {};
      const tb = self.itemOf(t);
      if (!tb) return;
      if (d.cell) {
        if (t.classList.contains('is-bad')) toast('“' + t.value.trim().slice(0, 20) + '” is not a number, so it is left out of the graph.', 'warning');
        return;
      }
      if (d.xcol) tb.xCol = t.value;
      else if (d.ycol) tb.yCol = t.value;
      else if (d.cof) {
        const col = tb.cols.find((c) => c.id === d.cof);
        if (col) col.of = t.value;
      } else return;
      self.touch();
      if (d.xcol || d.ycol || d.cof) self.rerenderItem(tb.id);
      self.draw();
    });

    root.addEventListener('focusin', (e) => {
      const d = e.target.dataset || {};
      if (d.expr) { self.setActive(d.expr); self._kbInput = e.target; return; }
      // The maths field's own hidden textarea: the row it sits in.
      const field = e.target.closest && e.target.closest('.flg-mq');
      const row = field && field.closest('.flg-item--expr');
      if (row) { self.setActive(row.dataset.id); self._kbInput = row.querySelector('.flg-expr'); }
    });

    root.addEventListener('keydown', (e) => {
      const t = e.target, d = t.dataset || {};
      if (d.cell && (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const tb = self.itemOf(t);
        if (!tb) return;
        const parts = d.cell.split(':');
        const r = +parts[0] + (e.key === 'ArrowUp' ? -1 : 1);
        const c = +parts[1];
        if (r < 0) return;
        e.preventDefault();
        if (r >= tb.rows.length) {
          tb.rows.push(tb.cols.map(() => ''));
          const body = t.closest('tbody');
          if (body) body.insertAdjacentHTML('beforeend', self.rowHTML(tb, r));
        }
        const box = t.closest('.flg-item');
        const next = box && box.querySelector('[data-cell="' + r + ':' + c + '"]');
        if (next) { next.focus(); next.select(); }
      } else if (d.expr && e.key === 'Enter') {
        e.preventDefault();
        self.exprEnter(d.expr);
      }
    });

    root.addEventListener('paste', (e) => {
      const t = e.target, d = t.dataset || {};
      // A screenshot of a table, pasted anywhere in the grapher, is scanned.
      const cd = e.clipboardData;
      const img = cd && cd.files && Array.prototype.find.call(cd.files, (f) => /^image\//.test(f.type));
      if (img && importer()) {
        e.preventDefault();
        const tb = d.cell ? self.itemOf(t) : null;
        self.runImport('image', tb && tb.type === 'table' ? tb : null, img);
        return;
      }
      if (!d.cell) return;
      const text = (e.clipboardData || window.clipboardData).getData('text') || '';
      if (!/[\n\t,;]|\s/.test(text.trim())) return;       // one value — let it through
      const tb = self.itemOf(t);
      if (!tb) return;
      const parts = d.cell.split(':');
      e.preventDefault();
      self.pasteBlock(tb, text, +parts[0], +parts[1]);
    });

    /* A CSV, Excel file or photo dropped anywhere on the grapher is imported —
       into the table it lands on, or else an empty or new one. */
    const hasFiles = (e) => !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0);
    root.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      // Refused, not ignored: an unhandled drop makes the browser open the
      // file in place of the grapher.
      if (!importer()) { e.dataTransfer.dropEffect = 'none'; return; }
      e.dataTransfer.dropEffect = 'copy';
      root.classList.add('is-drop');
    });
    root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('is-drop'); });
    root.addEventListener('drop', (e) => {
      root.classList.remove('is-drop');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      if (!importer()) return;
      const tb = self.itemOf(e.target);
      self.runImport(null, tb && tb.type === 'table' ? tb : null, f);
    });

    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      const d = b.dataset;
      if (d.add) { self.addItem(d.add); return; }
      if (b.hasAttribute('data-import')) { self.importMenu(b, null); return; }
      if (d.imp) { const tb = self.item(d.imt); self.runImport(d.imp, tb && tb.type === 'table' ? tb : null); return; }
      if (d.del) { self.removeItem(d.del); return; }
      if (d.swatch) { const it = self.item(d.swatch); if (it) self.swatchPop(it, b); return; }
      if (d.tool) { self.tool(d.tool, b); return; }
      if (d.pplay) { self.togglePlay(d.pplay); return; }
      if (d.hist) { self.stepHistory(d.hist === 'undo'); return; }
      if (b.hasAttribute('data-clearall')) { self.clearAll(); return; }
      if (b.hasAttribute('data-rres') || b.hasAttribute('data-rlog')) {
        const ex = self.itemOf(b);
        if (!ex || ex.type !== 'expr') return;
        if (b.hasAttribute('data-rres')) { if (ex.showResiduals) delete ex.showResiduals; else ex.showResiduals = true; }
        else { if (ex.logMode) delete ex.logMode; else ex.logMode = true; }
        self.touch();
        self.draw();
        return;
      }
      if (d.kb != null && b.classList.contains('flg-kbbtn')) { self.toggleKeypad(); return; }
      const tb = self.itemOf(b);
      if (!tb) return;
      if (d.lcol) { self.lineColourPop(tb, d.lcol, b); return; }
      if (b.hasAttribute('data-regadd')) { self.regressionPop(tb, b); return; }
      if (d.rdel != null && d.rdel !== '') {
        tb.rows.splice(+d.rdel, 1);
        if (!tb.rows.length) tb.rows.push(tb.cols.map(() => ''));
        self.touch();
        self.rerenderItem(tb.id);
        self.draw();
      } else if (d.fits) {
        self.fitsPop(tb, b);
      } else if (d.unfit) {
        tb.fits = (tb.fits || []).filter((f) => f !== d.unfit);
        self.touch();
        self.renderTfoot(tb);
        self.draw();
      } else if (d.manual) {
        self.addManual(tb);
        // A new line arrives with its handles out, ready to drag.
        self._manSel = tb.manuals[tb.manuals.length - 1] || null;
        self.touch();
        self.renderTfoot(tb);
        self._resHTML = null;
        self.draw();
      } else if (d.unmanual != null && d.unmanual !== '') {
        tb.manuals.splice(+d.unmanual, 1);
        self.touch();
        self.renderTfoot(tb);
        self._resHTML = null;
        self.draw();
      } else if (d.weighted) {
        tb.weighted = !tb.weighted;
        self.touch();
        self.renderTfoot(tb);
        self._resHTML = null;
        self.draw();
      } else if (d.minmax) {
        tb.minmax = !tb.minmax;
        self.touch();
        self.renderTfoot(tb);
        self._resHTML = null;
        self.draw();
      } else if (d.addcol) {
        openMenu(b, [
          { label: 'Value column', icon: ICON.plus, run: () => self.addColumn(tb, 'value') },
          { label: 'Uncertainty (±) column', icon: '<span class="flg-pm">±</span>', run: () => self.addColumn(tb, 'unc') },
          { label: 'Calculated column (formula)', icon: '<span class="flg-pm flg-pm--calc">=</span>', run: () => self.addColumn(tb, 'calc') },
        ]);
      } else if (d.cmenu) {
        const col = tb.cols.find((c) => c.id === d.cmenu);
        if (!col) return;
        const entries = [];
        if (col.role !== 'unc') {
          entries.push({ label: 'Plot on the x axis', run: () => { tb.xCol = col.id; self.touch(); self.rerenderItem(tb.id); self.draw(); } });
          entries.push({ label: 'Plot on the y axis', run: () => { tb.yCol = col.id; self.touch(); self.rerenderItem(tb.id); self.draw(); } });
          entries.push({ label: 'Add a ± column for it', icon: '<span class="flg-pm">±</span>', run: () => self.addColumn(tb, 'unc', col.id) });
        } else {
          entries.push({ label: 'Same ± for every row…', run: () => {
            const th = self.root.querySelector('[data-col="' + CSS.escape(col.id) + '"]');
            self.fillColumn(tb, col.id, th || b);
          } });
        }
        entries.push({ label: 'Delete column', danger: true, run: () => self.removeColumn(tb, col.id) });
        openMenu(b, entries);
      } else if (d.tmenu) {
        openMenu(b, [
          ...(importer() ? [
            { label: 'Scan a photo of a table…', icon: ICON.camera, run: () => self.runImport('image', tb) },
            { label: 'Open a CSV or Excel file…', icon: ICON.file, run: () => self.runImport('file', tb) },
          ] : []),
          { label: 'Paste data…', icon: ICON.clip, run: () => self.pastePrompt(tb, b) },
          { label: 'Clear the readings', run: () => {
            if (!window.confirm('Clear every reading in "' + tb.name + '"?')) return;
            tb.rows = [];
            for (let i = 0; i < 6; i++) tb.rows.push(tb.cols.map(() => ''));
            self.touch(); self.rerenderItem(tb.id); self.draw();
          } },
          { label: 'Delete table', danger: true, run: () => self.removeItem(tb.id) },
        ]);
      }
    });
  };

  /* ── Importing a table: a photo, a CSV or Excel file, or a paste ─────
     The reading and the review sheet live in flux-grapher-import.js; this
     decides which table the rows go into and writes them. */

  Grapher.prototype.importMenu = function (anchor, t) {
    const I = importer();
    const left = I && I.scansLeft ? I.scansLeft() : null;
    openMenu(anchor, [
      { label: 'Scan a photo of a table' + (left != null ? ' · ' + left + ' left today' : ''), icon: ICON.camera, run: () => this.runImport('image', t) },
      { label: 'Open a CSV or Excel file', icon: ICON.file, run: () => this.runImport('file', t) },
      { label: 'Paste from a spreadsheet', icon: ICON.clip, run: () => {
        const target = t || this.importTarget();
        const box = this.root.querySelector('.flg-item[data-id="' + CSS.escape(target.id) + '"] [data-tmenu]');
        this.pastePrompt(target, box || anchor);
      } },
    ]);
  };

  /** The table an import from the Import button fills: an empty one if
      there is one, otherwise a new one. */
  Grapher.prototype.importTarget = function () {
    const empty = this.doc.items.find((i) => i.type === 'table' && !i.rows.some((r) => r.some((c) => String(c).trim() !== '')));
    if (empty) return empty;
    const n = this.doc.items.filter((i) => i.type === 'table').length;
    const it = blankTable(n, this.kind);
    it.colour = PALETTE[this.doc.items.length % PALETTE.length];
    this.doc.items.push(it);
    this.renderItems();
    return it;
  };

  /** Pick (or take) a file, read it, show it for checking, then add it. */
  Grapher.prototype.runImport = async function (kind, t, file) {
    if (!IMPORT_ON && window.__fluxGrapherImport !== true) return;
    const I = importer();
    if (!I) { toast('Importing is still loading. Try again in a moment.', 'warning'); return; }
    // Scanning needs an account: ask before the photo is picked, not after.
    if ((kind === 'image' || (file && I.kindOf(file) === 'image')) && !(await I.hasSession())) {
      const C = window.FluxGraphCloud;
      if (this.surface === 'planner' || !C || !C.signInSheet) { toast('Sign in to Flux to scan photos of tables — it is free.', 'warning'); return; }
      if (!(await C.signInSheet('scan'))) return;
    }
    const f = file || await I.pick(kind);
    if (!f) return;
    const isPhoto = I.kindOf(f) === 'image';
    let table = null;
    try {
      if (isPhoto) {
        const busy = I.busySheet();
        let res;
        try {
          res = await I.scan(f, busy.show);
        } finally {
          if (!busy.cancelled) busy.close();
        }
        if (busy.cancelled) { if (res && res.url) URL.revokeObjectURL(res.url); return; }
        table = await I.review([{ name: 'Photo', grid: res.grid, headed: res.headed }],
          { from: 'photo', url: res.url, left: res.left, limit: res.limit });
      } else {
        const sources = await I.readFile(f);
        table = await I.review(sources, { from: 'file', fileName: f.name });
      }
    } catch (e) {
      if (e && e.code === 'auth') {
        const C = window.FluxGraphCloud;
        if (this.surface === 'planner' || !C || !C.signInSheet) { toast('Sign in to Flux to scan photos of tables — it is free.', 'warning'); return; }
        if (await C.signInSheet('scan')) this.runImport(kind, t, f);
        return;
      }
      toast((e && e.message) || 'Could not import that.', e && e.code === 'limit' ? 'warning' : 'error');
      return;
    }
    if (!table) return;
    const target = t && this.item(t.id) ? this.item(t.id) : this.importTarget();
    this.applyImport(target, table);
  };

  /**
   * Write an imported table in. An empty table takes its columns — names,
   * units and uncertainty columns — from the import; one with readings in
   * keeps its columns and gets the rows added after its last reading.
   */
  Grapher.prototype.applyImport = function (t, table) {
    const filled = t.rows.some((r) => r.some((c) => String(c).trim() !== ''));
    const n = table.rows.length;
    if (filled) {
      let r0 = 0;
      t.rows.forEach((r, i) => { if (r.some((c) => String(c).trim() !== '')) r0 = i + 1; });
      const room = Math.max(0, 2000 - r0);
      this.fillGrid(t, table.rows.slice(0, room), r0, 0);
      toast('Added ' + Math.min(n, room) + ' row' + (n === 1 ? '' : 's') + ' to "' + t.name + '".', 'success');
      return;
    }
    const fnMode = this.kind === 'functions';
    const tNo = this.doc.items.filter((i) => i.type === 'table').indexOf(t) + 1;
    const ids = table.cols.map(() => newId());
    let values = 0;
    t.cols = table.cols.map((c, j) => {
      if (c.role === 'unc') return { id: ids[j], name: '', unit: '', role: 'unc', of: ids[c.of] };
      values++;
      /* In Functions the columns are named like Desmos's, x1 and y1, so a
         regression can refer to them; the heading's unit still comes in. */
      const name = fnMode ? (values === 1 ? 'x' + tNo : values === 2 ? 'y' + tNo : '') : str(c.name, 40);
      return { id: ids[j], name: name, unit: str(c.unit, 20), role: 'value' };
    });
    if (fnMode) t.cols.forEach((c) => { if (c.role === 'value' && !c.name) c.name = this.freshName(t, 'c'); });
    t.rows = table.rows.map((r) => t.cols.map((_, j) => str(r[j], 40)));
    t.rows.push(t.cols.map(() => ''));
    const vals = t.cols.filter((c) => c.role === 'value');
    t.xCol = vals[0].id;
    t.yCol = (vals[1] || vals[0]).id;
    if (table.name && /^Data \d+$/.test(t.name)) t.name = str(table.name, 60);
    this.touch();
    this.renderItems();
    this.draw();
    if (this.kind === 'data') this.tool('home');
    const label = (c, fallback) => (c && c.name) || fallback;
    toast('Added ' + n + ' row' + (n === 1 ? '' : 's') + '. ' + label(vals[0], 'The first column') + ' is on x and '
      + label(vals[1] || vals[0], 'the second') + ' on y — change that in a column\'s menu.', 'success');
  };

  Grapher.prototype.pastePrompt = function (t, anchor) {
    const self = this;
    openPop(anchor, '<form class="flg-fill flg-fill--paste"><label>Paste columns from a spreadsheet'
      + '<textarea rows="6" placeholder="1.0&#9;2.1&#10;2.0&#9;3.9" aria-label="Data to paste"></textarea></label>'
      + '<button type="submit" class="flg-btn">Add to table</button></form>', (el) => {
      const ta = el.querySelector('textarea');
      ta.focus();
      el.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        // Start after the last row that has anything in it.
        let r0 = 0;
        t.rows.forEach((r, i) => { if (r.some((c) => String(c).trim() !== '')) r0 = i + 1; });
        closePop();
        if (!self.pasteBlock(t, ta.value, r0, 0)) toast('No numbers found in that.', 'warning');
      });
    });
  };

  /* ── Keypad ─────────────────────────────────────────────────────────── */

  Grapher.prototype.toggleKeypad = function (force) {
    const open = typeof force === 'boolean' ? force : !this.kbOpen;
    this.kbOpen = open;
    try { localStorage.setItem(KB_KEY, open ? '1' : '0'); } catch (e) {}
    const kb = this.$('Kb');
    const btn = this.root.querySelector('.flg-kbbtn');
    if (btn) btn.setAttribute('aria-pressed', String(open));
    this.root.classList.toggle('has-kb', open);
    // With the keypad up, a phone should not also raise its own keyboard.
    this.root.querySelectorAll('.flg-expr, .flg-mq textarea').forEach((el) => {
      if (open) el.setAttribute('inputmode', 'none'); else el.removeAttribute('inputmode');
    });
    if (!kb) return;
    kb.hidden = !open;
    if (open) {
      this.renderKeypad(this._kbPage || 'main');
      const t = this.kbTarget();
      // Carry on from the end of the equation, the way you would by hand.
      if (t && t._mf) { t._mf.focus(); t._mf.moveToRightEnd(); } else if (t) {
        t.focus({ preventScroll: true });
        t.setSelectionRange(t.value.length, t.value.length);
      }
    }
    this.draw();
  };

  Grapher.prototype.renderKeypad = function (page) {
    const kb = this.$('Kb');
    if (!kb) return;
    this._kbPage = KEYPADS[page] ? page : 'main';
    const rows = KEYPADS[this._kbPage];
    kb.innerHTML = '<div class="flg-kb-in flg-kb--' + this._kbPage + '">'
      + rows.map((row) => '<div class="flg-kb-row">' + row.map((k) => {
        if (!k) return '<span class="flg-kb-gap"></span>';
        const label = k[0], ins = k[1] == null ? k[0] : k[1], cls = k[2] || '';
        return '<button type="button" class="flg-key ' + cls.split(' ').map((c) => c && 'is-' + c).join(' ') + '" data-key="' + esc(ins) + '"'
          + ' aria-label="' + esc(label === '⌫' ? 'Delete' : label === '↵' ? 'Enter' : label) + '">' + esc(label) + '</button>';
      }).join('') + '</div>').join('')
      + '<button type="button" class="flg-kb-close" data-key="@close" aria-label="Hide the keyboard" title="Hide the keyboard">' + ICON.chev + '</button>'
      + '</div>';
  };

  /** The equation the keypad types into: the one last edited, else the active one. */
  Grapher.prototype.kbTarget = function () {
    if (this._kbInput && this.root.contains(this._kbInput)) return this._kbInput;
    let el = this.root.querySelector('.flg-item--expr.is-active .flg-expr') || this.root.querySelector('.flg-expr');
    if (!el) {
      this.addItem('expr');
      el = this.root.querySelector('.flg-item--expr:last-of-type .flg-expr') || this.root.querySelector('.flg-expr');
    }
    this._kbInput = el;
    return el;
  };

  Grapher.prototype.kbPress = function (key) {
    if (key === '@close') { this.toggleKeypad(false); return; }
    if (key === '@main' || key === '@fn' || key === '@abc') { this.renderKeypad(key.slice(1)); return; }
    const el = this.kbTarget();
    if (!el) return;
    if (el._mf) {
      el._mf.focus();
      if (key === '@enter') {
        const row = el.closest('.flg-item');
        if (row) this.exprEnter(row.dataset.id);
      } else window.FluxMathField.press(el._mf, key);
      return;
    }
    el.focus({ preventScroll: true });
    const v = el.value;
    let a = el.selectionStart == null ? v.length : el.selectionStart;
    let b = el.selectionEnd == null ? a : el.selectionEnd;
    if (key === '@left') { const c = Math.max(0, a === b ? a - 1 : a); el.setSelectionRange(c, c); return; }
    if (key === '@right') { const c = Math.min(v.length, a === b ? b + 1 : b); el.setSelectionRange(c, c); return; }
    if (key === '@enter') {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return;
    }
    let next, caret;
    if (key === '@back') {
      if (a === b) {
        if (a === 0) return;
        // Deleting into a function name takes the whole name: "sin(|" → "|".
        const before = v.slice(0, a);
        const fn = /([a-zA-Z]{2,})\($/.exec(before);
        a = fn && KNOWN_FNS.indexOf(fn[1].toLowerCase()) >= 0 ? a - fn[0].length : a - 1;
        // …and its empty closing bracket with it.
        if (fn && v[b] === ')') b += 1;
      }
      next = v.slice(0, a) + v.slice(b);
      caret = a;
    } else {
      const mark = key.indexOf('|');
      const text = key.replace('|', '');
      next = v.slice(0, a) + text + v.slice(b);
      caret = a + (mark >= 0 ? mark : text.length);
    }
    el.value = next;
    el.setSelectionRange(caret, caret);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  /* ── Sliders that play ──────────────────────────────────────────────── */

  Grapher.prototype.togglePlay = function (k) {
    if (this._play && this._play.k === k) { this.stopPlay(); this.renderParams(); return; }
    this.stopPlay();
    const p = this.doc.params[k];
    if (!p) return;
    this._play = { k: k, dir: 1 };
    const self = this;
    let last = performance.now();
    const step = (now) => {
      if (!self._play || self._play.k !== k || !self.doc.params[k]) return;
      const dt = Math.min(64, now - last);
      last = now;
      const q = self.doc.params[k];
      let v = q.v + self._play.dir * (q.max - q.min) * dt / 4000;
      if (v > q.max) { v = q.max; self._play.dir = -1; }
      if (v < q.min) { v = q.min; self._play.dir = 1; }
      q.v = v;
      self.scope[k] = v;
      const range = self.root.querySelector('[data-prange="' + k + '"]');
      const val = self.root.querySelector('[data-pval="' + k + '"]');
      if (range) range.value = v;
      if (val && val !== document.activeElement) val.value = fmtCoord(Math.round(v / q.step) * q.step, 1).replace('−', '-');
      self._drawNow();
      self._play.raf = requestAnimationFrame(step);
    };
    this._play.raf = requestAnimationFrame(step);
    this.renderParams();
  };
  Grapher.prototype.stopPlay = function () {
    if (this._play && this._play.raf) cancelAnimationFrame(this._play.raf);
    this._play = null;
  };

  /* ── The view ───────────────────────────────────────────────────────── */

  Grapher.prototype.autoView = function () {
    let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity;
    this.doc.items.forEach((it) => {
      if (it.type !== 'table' || it.hidden) return;
      tablePoints(it).forEach((p) => {
        xLo = Math.min(xLo, p.x - p.dx); xHi = Math.max(xHi, p.x + p.dx);
        yLo = Math.min(yLo, p.y - p.dy); yHi = Math.max(yHi, p.y + p.dy);
      });
    });
    if (!Number.isFinite(xLo)) return { xLo: 0, xHi: 10, yLo: 0, yHi: 10 };
    /* Keep the origin in frame when the data is not far from it — the
       intercept is usually the question — but not when it would squash
       readings of 100…110 into a sliver at the top. */
    if (xLo > 0 && xLo < 0.35 * xHi) xLo = 0;
    if (xHi < 0 && xHi > 0.35 * xLo) xHi = 0;
    if (yLo > 0 && yLo < 0.35 * yHi) yLo = 0;
    if (yHi < 0 && yHi > 0.35 * yLo) yHi = 0;
    if (xLo === xHi) { xLo -= 1; xHi += 1; }
    if (yLo === yHi) { yLo -= 1; yHi += 1; }
    const px = (xHi - xLo) * 0.07, py = (yHi - yLo) * 0.09;
    return {
      xLo: xLo === 0 ? 0 : xLo - px, xHi: xHi === 0 ? 0 : xHi + px,
      yLo: yLo === 0 ? 0 : yLo - py, yHi: yHi === 0 ? 0 : yHi + py,
    };
  };

  Grapher.prototype.axisTitles = function () {
    const d = this.doc;
    let xn = d.xLabel, xu = d.xUnit, yn = d.yLabel, yu = d.yUnit;
    if (d.kind === 'data' && (!xn || !yn)) {
      // Unnamed axes take their names from the columns being plotted.
      const t = d.items.find((i) => i.type === 'table' && !i.hidden);
      if (t) {
        const cx = t.cols.find((c) => c.id === t.xCol), cy = t.cols.find((c) => c.id === t.yCol);
        if (!xn && cx) { xn = cx.name; if (!xu) xu = cx.unit; }
        if (!yn && cy) { yn = cy.name; if (!yu) yu = cy.unit; }
      }
    }
    return { x: axisTitle(xn, xu), y: axisTitle(yn, yu) };
  };

  Grapher.prototype.frame = function (W, H, print) {
    if (this.kind === 'functions') return { L: 0, T: 0, R: W, B: H, pw: W, ph: H, box: false };
    const at = this.axisTitles();
    /* The left margin follows the widest y label, so "−0.00125" is never
       clipped and "5" does not waste 60px of plot. */
    const pre = this.viewFor({ L: 0, T: 0, pw: Math.max(1, W - 80), ph: Math.max(1, H - 80) });
    const step = pre.yHi > pre.yLo ? niceStep(pre.yHi - pre.yLo, Math.max(2, (H - 80) / 64)) : 1;
    const widest = tickValues(pre.yLo, pre.yHi, step).reduce((m, t) => Math.max(m, fmtTick(t, step).length), 1);
    const L = Math.round(widest * 7.2 + 18 + (at.y ? 22 : 0));
    const T = this.doc.title ? 44 : 16;
    const B = 30 + (at.x ? 26 : 0);
    /* On screen the zoom buttons stand in the bottom-right corner, and at 18 px
       they sat on the last x-axis number. Where there is room, leave them a
       gutter; phones lift the buttons instead (flux-grapher.css). Saved images
       have no buttons, so no gutter. */
    const R = print || W < 600 ? 18 : 68;
    return { L: L, T: T, R: W - R, B: H - B, pw: Math.max(10, W - R - L), ph: Math.max(10, H - B - T), box: true };
  };

  Grapher.prototype.viewFor = function (fr) {
    const w = this.doc.win;
    const auto = this.kind === 'data' && w.auto;
    let v = auto ? this.autoView()
      : { xLo: w.xMin, xHi: w.xMax, yLo: w.yMin, yHi: w.yMax };
    if (w.square && fr.pw > 0 && fr.ph > 0) {
      if (auto) {
        /* Fitting to the data with equal scales: widen whichever axis needs it
           so every reading stays in view. Deriving y from the x range, as a
           typed window does, squeezed 12…62 into a band from 31 to 36 — the
           readings vanished and "Fit to the data" brought the same view back.
           An axis that starts at zero keeps zero at its edge. */
        const s = Math.max((v.xHi - v.xLo) / fr.pw, (v.yHi - v.yLo) / fr.ph);
        const grow = (lo, hi, span) => (lo === 0 ? [0, span] : hi === 0 ? [-span, 0]
          : [(lo + hi) / 2 - span / 2, (lo + hi) / 2 + span / 2]);
        const gx = grow(v.xLo, v.xHi, s * fr.pw), gy = grow(v.yLo, v.yHi, s * fr.ph);
        v = { xLo: gx[0], xHi: gx[1], yLo: gy[0], yHi: gy[1] };
      } else {
        const cy = (v.yLo + v.yHi) / 2, half = (v.xHi - v.xLo) * fr.ph / fr.pw / 2;
        v = { xLo: v.xLo, xHi: v.xHi, yLo: cy - half, yHi: cy + half };
      }
    }
    return v;
  };

  Grapher.prototype.setView = function (v) {
    const sx = v.xHi - v.xLo, sy = v.yHi - v.yLo;
    // Past these the arithmetic, not the graph, is what you would be looking at.
    if (!(sx > 1e-10 && sx < 1e12 && sy > 1e-10 && sy < 1e12)) return;
    const w = this.doc.win;
    w.auto = false;
    w.xMin = v.xLo; w.xMax = v.xHi; w.yMin = v.yLo; w.yMax = v.yHi;
    this.viewChanged();
  };

  Grapher.prototype.viewChanged = function () {
    if (this.surface === 'planner') {
      clearTimeout(this._saveT);
      this._saveT = setTimeout(() => this.persistLocal(), 500);
    }
    this.draw();
    this.syncWindowForm();
  };

  Grapher.prototype.zoomAt = function (px, py, f) {
    const L = this._last;
    if (!L) return;
    const v = L.v, m = L.m;
    const x = m.ix(px), y = m.iy(py);
    this.setView({
      xLo: x - (x - v.xLo) * f, xHi: x + (v.xHi - x) * f,
      yLo: y - (y - v.yLo) * f, yHi: y + (v.yHi - y) * f,
    });
  };

  Grapher.prototype.panBy = function (dx, dy) {
    const L = this._last;
    if (!L) return;
    const v = L.v, m = L.m;
    this.setView({ xLo: v.xLo - dx / m.kx, xHi: v.xHi - dx / m.kx, yLo: v.yLo + dy / m.ky, yHi: v.yHi + dy / m.ky });
  };

  Grapher.prototype.resetView = function () {
    const w = this.doc.win;
    if (this.kind === 'data') w.auto = true;
    else { w.xMin = -10; w.xMax = 10; w.yMin = -7; w.yMax = 7; w.square = true; }
    this.viewChanged();
  };

  Grapher.prototype.tool = function (name, btn) {
    const L = this._last;
    if (name === 'rail') {
      this.railHidden = !this.railHidden;
      this.root.classList.toggle('is-railless', this.railHidden);
      this.draw();
      return;
    }
    if (name === 'home') { this.resetView(); return; }
    if (name === 'win') { this.windowPop(btn); return; }
    if (!L) return;
    const cx = L.fr.L + L.fr.pw / 2, cy = L.fr.T + L.fr.ph / 2;
    this.zoomAt(cx, cy, name === 'in' ? 0.7 : 1 / 0.7);
  };

  /* ── Window, title and axes ─────────────────────────────────────────── */

  Grapher.prototype.windowPop = function (anchor) {
    const self = this, d = this.doc, data = this.kind === 'data';
    const v = this._last ? this._last.v : this.viewFor({ pw: 1, ph: 1 });
    const span = Math.max(v.xHi - v.xLo, v.yHi - v.yLo);
    const r = (n) => fmtCoord(n, span).replace('−', '-');
    const at = this.axisTitles();
    const row = (ax) => '<div class="flg-wrow"><span class="flg-wax">' + ax + '</span>'
      + '<input type="text" inputmode="decimal" data-wn="' + ax + 'Min" value="' + r(ax === 'x' ? v.xLo : v.yLo) + '" aria-label="' + ax + ' minimum">'
      + '<span class="flg-wto">to</span>'
      + '<input type="text" inputmode="decimal" data-wn="' + ax + 'Max" value="' + r(ax === 'x' ? v.xHi : v.yHi) + '" aria-label="' + ax + ' maximum">'
      + '</div>'
      + '<div class="flg-wrow flg-wrow--lab"><span class="flg-wax"></span>'
      + '<input type="text" data-wd="' + ax + 'Label" value="' + esc(d[ax + 'Label']) + '" placeholder="'
      + esc(((ax === 'x' ? at.x : at.y) || '').split(' / ')[0] || ax + ' axis name') + '" aria-label="' + ax + ' axis name">'
      + '<input type="text" class="flg-wunit" data-wd="' + ax + 'Unit" value="' + esc(supUnit(d[ax + 'Unit'])) + '" placeholder="unit" aria-label="' + ax + ' axis unit">'
      + '</div>';
    const html = '<div class="flg-win">'
      + '<input type="text" class="flg-wtitle" data-wd="title" value="' + esc(d.title) + '" placeholder="Graph title" aria-label="Graph title">'
      + row('x') + row('y')
      + '<div class="flg-wflags">'
      + (data ? '<label><input type="checkbox" data-wf="auto"' + (d.win.auto ? ' checked' : '') + '> Fit to data</label>' : '')
      + '<label><input type="checkbox" data-wf="square"' + (d.win.square ? ' checked' : '') + '> Square grid</label>'
      + '<label><input type="checkbox" data-wf="grid"' + (d.win.grid ? ' checked' : '') + '> Gridlines</label>'
      + '</div></div>';
    openPop(anchor, html, (el) => {
      self._winEl = el;
      el.addEventListener('input', (e) => {
        const t = e.target, ds = t.dataset;
        if (ds.wd) {
          if (/Unit$/.test(ds.wd)) liveSupUnit(t, e);
          d[ds.wd] = t.value.slice(0, 120);
          self.touch();
          self.draw();
          return;
        }
        if (ds.wn) {
          const ax = ds.wn[0];
          const lo = num(el.querySelector('[data-wn="' + ax + 'Min"]').value);
          const hi = num(el.querySelector('[data-wn="' + ax + 'Max"]').value);
          // Ignore a half-typed range rather than collapsing the axis to nothing.
          if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(hi > lo)) return;
          const cur = self._last ? self._last.v : v;
          const next = { xLo: cur.xLo, xHi: cur.xHi, yLo: cur.yLo, yHi: cur.yHi };
          if (ax === 'x') { next.xLo = lo; next.xHi = hi; } else { next.yLo = lo; next.yHi = hi; }
          // Typing a y range is asking for exactly that range.
          if (ax === 'y' && d.win.square) {
            d.win.square = false;
            const sq = el.querySelector('[data-wf="square"]');
            if (sq) sq.checked = false;
          }
          const auto = el.querySelector('[data-wf="auto"]');
          if (auto) auto.checked = false;
          self._winTyping = true;
          self.setView(next);
          self._winTyping = false;
        }
      });
      el.addEventListener('change', (e) => {
        const f = e.target.dataset.wf;
        if (!f) return;
        d.win[f] = e.target.checked;
        self.touch();
        self.viewChanged();
      });
    }, () => { self._winEl = null; });
  };

  /** Keep the typed-in window numbers honest while the graph is dragged. */
  Grapher.prototype.syncWindowForm = function () {
    const el = this._winEl;
    if (!el || this._winTyping || !this._last) return;
    const self = this;
    // After the redraw, so the numbers are the ones now on screen.
    setTimeout(() => {
      if (!self._last || self._winEl !== el) return;
      const v = self._last.v;
      const span = Math.max(v.xHi - v.xLo, v.yHi - v.yLo);
      const set = (k, n) => {
        const inp = el.querySelector('[data-wn="' + k + '"]');
        if (inp && inp !== document.activeElement) inp.value = fmtCoord(n, span).replace('−', '-');
      };
      set('xMin', v.xLo); set('xMax', v.xHi); set('yMin', v.yLo); set('yMax', v.yHi);
      const auto = el.querySelector('[data-wf="auto"]');
      if (auto) auto.checked = !!self.doc.win.auto;
    }, 140);
  };

  /* ── Drawing ────────────────────────────────────────────────────────── */

  Grapher.prototype.draw = function () {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; clearTimeout(this._drawT); this._drawNow(); });
    // A hidden document never runs rAF; the timer makes sure the plot still appears.
    clearTimeout(this._drawT);
    this._drawT = setTimeout(() => {
      if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; this._drawNow(); }
    }, 120);
  };

  Grapher.prototype._drawNow = function () {
    const plot = this.$('Plot');
    if (!plot) return;
    const W = Math.round(plot.clientWidth), H = Math.round(plot.clientHeight);
    if (W < 20 || H < 20) return;
    this.resolve();
    plot.innerHTML = this.svg(W, H, false);
    this.renderResults();
    this.syncAutoNames();
    this.paintRowInfo();
  };

  /** Sample f across the view as polylines, broken at gaps and poles. */
  function curvePaths(f, m, v, fr, attrs) {
    const N = Math.max(240, Math.min(2400, Math.round(fr.pw * 1.4)));
    const span = v.yHi - v.yLo, lim = span * 6;
    let out = '', run = [], prev = null;
    const flush = () => {
      if (run.length > 1) out += '<polyline points="' + run.join(' ') + '" fill="none" ' + attrs + '/>';
      run = [];
    };
    for (let i = 0; i <= N; i++) {
      const x = v.xLo + (v.xHi - v.xLo) * i / N;
      const y = f(x);
      if (!Number.isFinite(y)) { flush(); prev = null; continue; }
      /* tan x and 1/x jump from far above to far below between two samples.
         Joining them draws a vertical streak that is not part of the curve. */
      if (prev !== null && Math.abs(y - prev) > span
        && ((y > v.yHi && prev < v.yLo) || (y < v.yLo && prev > v.yHi) || Math.abs(y - prev) > span * 4)) flush();
      prev = y;
      run.push(m.sx(x).toFixed(1) + ',' + m.sy(clamp(y, v.yLo - lim, v.yHi + lim)).toFixed(1));
    }
    flush();
    return out;
  }

  /**
   * Draw a relation F(x, y) ~ 0 by marching squares. F is sampled on a grid
   * of cells a few pixels across; wherever it changes sign along a cell edge
   * the curve crosses that edge, and the crossings are joined cell to cell
   * into whole lines (so a dashed edge dashes evenly instead of restarting in
   * every cell). A sign change across a pole — 1/x leaping from +∞ to −∞ —
   * is not a crossing, so each one is checked: at a real crossing F is near
   * zero, at a pole it is huge. For < and > the cells where the relation
   * holds are filled too, whole cells merged into runs.
   */
  function implicitSVG(F, op, m, v, fr, colour, lineAttrs) {
    const cell = Math.max(4, Math.sqrt((fr.pw * fr.ph) / 60000));
    const nx = Math.max(16, Math.ceil(fr.pw / cell)), ny = Math.max(16, Math.ceil(fr.ph / cell));
    const W = nx + 1;
    const xs = new Float64Array(nx + 1), ys = new Float64Array(ny + 1);
    const px = new Float64Array(nx + 1), py = new Float64Array(ny + 1);
    for (let i = 0; i <= nx; i++) { xs[i] = v.xLo + (v.xHi - v.xLo) * i / nx; px[i] = m.sx(xs[i]); }
    for (let j = 0; j <= ny; j++) { ys[j] = v.yLo + (v.yHi - v.yLo) * j / ny; py[j] = m.sy(ys[j]); }
    const val = new Float64Array(W * (ny + 1));
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const f = F(xs[i], ys[j]);
        val[j * W + i] = Number.isFinite(f) ? f : NaN;
      }
    }

    // Where the curve crosses an edge, found once per edge and shared by the two cells beside it.
    const hit = new Map();
    function crossing(key, x0, y0, f0, x1, y1, f1) {
      if (hit.has(key)) return hit.get(key);
      let t = f0 / (f0 - f1);
      if (!(t >= 0 && t <= 1)) t = 0.5;
      let x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const fc = F(x, y);
      let r = null;
      if (Number.isFinite(fc) && Math.abs(fc) <= Math.max(Math.abs(f0), Math.abs(f1)) * 0.75 + 1e-12) {
        // One more step of false position: smoother curves from the same grid.
        const t2 = (fc > 0) === (f0 > 0) ? t + (1 - t) * (fc / (fc - f1)) : t * (f0 / (f0 - fc));
        if (fc !== 0 && t2 >= 0 && t2 <= 1) { x = x0 + (x1 - x0) * t2; y = y0 + (y1 - y0) * t2; }
        r = [m.sx(x), m.sy(y)];
      }
      hit.set(key, r);
      return r;
    }
    const H = (i, j) => (j * W + i) * 2;        // the edge from (i, j) to (i + 1, j)
    const V = (i, j) => (j * W + i) * 2 + 1;    // the edge from (i, j) to (i, j + 1)

    const want = op === '<' || op === '<=' ? -1 : op === '>' || op === '>=' ? 1 : 0;
    const holds = (f) => (want < 0 ? f < 0 : f > 0);
    const segs = [];
    let fill = '';
    const P = (q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1);

    for (let j = 0; j < ny; j++) {
      let run = -1;
      const endRun = (i) => {
        if (run >= 0) fill += 'M' + px[run].toFixed(1) + ' ' + py[j].toFixed(1) + 'H' + px[i].toFixed(1) + 'V' + py[j + 1].toFixed(1) + 'H' + px[run].toFixed(1) + 'Z';
        run = -1;
      };
      for (let i = 0; i < nx; i++) {
        const a = val[j * W + i], b = val[j * W + i + 1], c = val[(j + 1) * W + i + 1], d = val[(j + 1) * W + i];
        if (a !== a || b !== b || c !== c || d !== d) { endRun(i); continue; }
        const sa = a > 0, sb = b > 0, sc = c > 0, sd = d > 0;
        const eB = sa !== sb ? crossing(H(i, j), xs[i], ys[j], a, xs[i + 1], ys[j], b) : undefined;
        const eR = sb !== sc ? crossing(V(i + 1, j), xs[i + 1], ys[j], b, xs[i + 1], ys[j + 1], c) : undefined;
        const eT = sd !== sc ? crossing(H(i, j + 1), xs[i], ys[j + 1], d, xs[i + 1], ys[j + 1], c) : undefined;
        const eL = sa !== sd ? crossing(V(i, j), xs[i], ys[j], a, xs[i], ys[j + 1], d) : undefined;
        const keys = [];
        if (eB !== undefined) keys.push([H(i, j), eB]);
        if (eR !== undefined) keys.push([V(i + 1, j), eR]);
        if (eT !== undefined) keys.push([H(i, j + 1), eT]);
        if (eL !== undefined) keys.push([V(i, j), eL]);
        const seg = (p, q) => { if (p[1] && q[1]) segs.push([p[0], q[0]]); };
        if (keys.length === 2) seg(keys[0], keys[1]);
        else if (keys.length === 4) {
          // A saddle: the middle of the cell decides which corners are joined.
          const mid = F((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2);
          if ((mid > 0) === sa) { seg(keys[0], keys[1]); seg(keys[2], keys[3]); } else { seg(keys[0], keys[3]); seg(keys[1], keys[2]); }
        }
        if (!want) continue;
        if (holds(a) && holds(b) && holds(c) && holds(d)) { if (run < 0) run = i; continue; }
        endRun(i);
        // Part of the cell: its corners that hold and the crossings between, in order round the cell.
        const corners = [[a, px[i], py[j]], [b, px[i + 1], py[j]], [c, px[i + 1], py[j + 1]], [d, px[i], py[j + 1]]];
        const between = [eB, eR, eT, eL];
        const poly = [];
        let broken = false;
        for (let k = 0; k < 4; k++) {
          if (holds(corners[k][0])) poly.push(corners[k][1].toFixed(1) + ' ' + corners[k][2].toFixed(1));
          if (between[k] === null) broken = true;
          else if (between[k]) poly.push(P(between[k]));
        }
        if (!broken && poly.length >= 3) fill += 'M' + poly.join('L') + 'Z';
      }
      endRun(nx);
    }

    // Join the pieces into lines.
    const byKey = new Map();
    segs.forEach((s, n) => s.forEach((k) => { const l = byKey.get(k); if (l) l.push(n); else byKey.set(k, [n]); }));
    const used = new Uint8Array(segs.length);
    const grow = (chain) => {
      for (;;) {
        const last = chain[chain.length - 1];
        const next = (byKey.get(last) || []).find((n) => !used[n]);
        if (next == null) return;
        used[next] = 1;
        chain.push(segs[next][0] === last ? segs[next][1] : segs[next][0]);
      }
    };
    let line = '';
    for (let n = 0; n < segs.length; n++) {
      if (used[n]) continue;
      used[n] = 1;
      const chain = [segs[n][0], segs[n][1]];
      grow(chain);
      chain.reverse();
      grow(chain);
      line += 'M' + chain.map((k) => P(hit.get(k))).join('L');
    }
    let out = '';
    if (fill) out += '<path class="flg-region" d="' + fill + '" fill="' + colour + '" fill-opacity=".2" stroke="none"/>';
    if (line) out += '<path d="' + line + '" fill="none" ' + lineAttrs + '/>';
    return out;
  }

  /** Fit a formula typed by hand: every letter except x is a number to find. */
  function customFit(expr, pts) {
    const E = window.FluxExpr, F = window.FluxLabFit;
    const src = String(expr || '').trim().replace(/^y\s*=\s*/i, '');
    if (!src) return { error: 'Type a formula to fit, like A*sin(B*x) + C.' };
    if (!E || !F || !F.nonlinear) return { error: 'The fitting engine has not loaded.' };
    const scope = {};
    const r = E.tryCompile(src, 'x', { params: true, scope: scope });
    if (r.error) return { error: r.error };
    const names = r.params;
    if (!names.length) return { error: 'Give the formula at least one letter to fit, like A or k.' };
    const model = (q, x) => { for (let i = 0; i < names.length; i++) scope[names[i]] = q[i]; return r.fn(x); };
    const out = F.nonlinear('custom', names, model, names.map(() => 1), pts.map((p) => p.x), pts.map((p) => p.y));
    if (out.error) return { error: out.error };
    out.equation = () => 'y = ' + src;
    return { fit: out };
  }

  /* Fits are worked out once per change, not on every frame and every mouse
     move — a sine or a custom formula is an iterative search. */
  const FIT_CACHE = new WeakMap();

  /** Every fit switched on for a table: [{ kind, name, res, dash }]. */
  /* The automatic fit says what *type* of line it chose (Azfer, 2026-09-30):
     the menu's names describe a line ("Through the origin") rather than name
     its type, so "Best fit: Through the origin" did not read as one. The
     general form goes beside it in the results. */
  const FIT_TYPES = { linear: 'Linear', proportional: 'Proportional', quadratic: 'Quadratic', power: 'Power', exponential: 'Exponential',
    logarithmic: 'Logarithmic', cubic: 'Cubic', inverse: 'Inverse', inverseSquare: 'Inverse square', sine: 'Sinusoidal' };

  Grapher.prototype.fitsFor = function (t, pts) {
    const F = window.FluxLabFit;
    if (!F || pts.length < 2 || !t.fits || !t.fits.length) return [];
    const weighted = this.kind === 'data' && !!t.weighted;
    const sig = JSON.stringify([pts, t.fits, t.custom ? t.custom.expr : '', weighted]);
    const hit = FIT_CACHE.get(t);
    if (hit && hit.sig === sig) return hit.list;
    const canWeight = (k) => weighted && (F.WEIGHTABLE || []).indexOf(k) >= 0;
    const list = t.fits.map((kind, i) => {
      let res, name = this.fitName(kind), note = '', form = '';
      if (kind === 'custom') res = customFit(t.custom && t.custom.expr, pts);
      else if (kind === 'auto') {
        const b = F.best ? F.best(pts) : { error: 'Automatic fitting has not loaded.' };
        res = b.error ? { error: b.error } : { fit: b.fit };
        if (!b.error) {
          name = 'Best fit: ' + (FIT_TYPES[b.kind] || b.name);
          const k = fitKinds().find((x) => x.id === b.kind);
          form = k && k.hint ? k.hint : '';
          // The type is chosen on the readings; its line is then weighted like any other.
          if (canWeight(b.kind)) res = F.fit(b.kind, pts, { weighted: true });
        }
      } else res = F.fit(kind, pts, { weighted: canWeight(kind) });
      if (res && res.fit && res.fit.weighted) name += ' (weighted)';
      else if (weighted && kind !== 'auto') note = 'Not weighted — only straight-line, polynomial and inverse fits use the error bars.';
      return { kind: kind, name: name, form: form, res: res, note: note, dash: DASHES[i % DASHES.length] };
    });
    FIT_CACHE.set(t, { sig: sig, list: list });
    return list;
  };

  /* ── The manual line ─────────────────────────────────────────────────
     Graphical Analysis's "manual fit": a straight line you drag into place
     by eye, held by two handles. Its gradient and intercept are reported
     beside the computed fit, with the root-mean-square distance from the
     readings so the two can be compared honestly. */
  Grapher.prototype.addManual = function (t) {
    if (!Array.isArray(t.manuals)) t.manuals = [];
    if (t.manuals.length >= MAX_MANUAL) return;
    const k = t.manuals.length;
    const pts = tablePoints(t).slice().sort((a, b) => a.x - b.x);
    if (pts.length >= 2 && pts[pts.length - 1].x > pts[0].x) {
      // The first starts through the first and last readings — a sensible
      // guess to adjust. Later ones pivot about the middle of the data,
      // alternately steeper and shallower, ready to be dragged onto the
      // corners of the error bars.
      const a = pts[0], b = pts[pts.length - 1];
      const m0 = (b.y - a.y) / (b.x - a.x);
      let mx = 0, my = 0;
      pts.forEach((p) => { mx += p.x; my += p.y; });
      mx /= pts.length; my /= pts.length;
      const step = Math.ceil(k / 2) * 0.2;
      const m = k === 0 ? m0 : m0 * (k % 2 ? 1 + step : 1 - step);
      const c = k === 0 ? a.y - m0 * a.x : my - m * mx;
      t.manuals.push({ x1: a.x, y1: m * a.x + c, x2: b.x, y2: m * b.x + c });
      return;
    }
    const v = this._last ? this._last.v : { xLo: 0, xHi: 10, yLo: 0, yHi: 10 };
    const w = v.xHi - v.xLo, h = v.yHi - v.yLo;
    const off = k * 0.08;
    t.manuals.push({ x1: v.xLo + w * 0.25, y1: v.yLo + h * (0.3 + off), x2: v.xLo + w * 0.75, y2: v.yLo + h * (0.7 - off) });
  };

  function manualLine(mn) {
    const m = (mn.y2 - mn.y1) / (mn.x2 - mn.x1);
    const c = mn.y1 - m * mn.x1;
    return { m: m, c: c, predict: (x) => m * x + c };
  }
  function manualName(t, i) {
    return (t.manuals || []).length > 1 ? 'Manual line ' + (i + 1) : 'Manual line';
  }
  function manualEq(ml) {
    return 'y = ' + fmt(ml.m) + 'x ' + (ml.c < 0 ? '− ' : '+ ') + fmt(Math.abs(ml.c));
  }

  Grapher.prototype.drawManual = function (t, mn, i, m, v, fr, print) {
    const L = manualLine(mn);
    const col = manualColour(t, mn);
    const ya = L.predict(v.xLo), yb = L.predict(v.xHi);
    let s = '<line x1="' + m.sx(v.xLo) + '" y1="' + m.sy(ya) + '" x2="' + m.sx(v.xHi) + '" y2="' + m.sy(yb)
      + '" stroke="' + col + '" stroke-width="2.4" stroke-opacity=".85" stroke-dasharray="1 0"'
      + (print ? '' : ' class="flg-manual"') + '/>';
    const many = t.manuals.length > 1;
    // The handles belong to the line you last clicked; the rest are plain lines
    // until you click them, so a graph with several stays readable.
    if (!print && this._manSel === mn) {
      [[mn.x1, mn.y1], [mn.x2, mn.y2]].forEach((pt) => {
        s += '<circle class="flg-mhandle" cx="' + m.sx(pt[0]).toFixed(1) + '" cy="' + m.sy(pt[1]).toFixed(1)
          + '" r="7" fill="#ffffff" stroke="' + col + '" stroke-width="3"/>';
      });
    }
    if (many) {
      // Numbered beside its right-hand handle, so "line 2" in the results can be found on the graph.
      const right = mn.x2 >= mn.x1 ? [mn.x2, mn.y2] : [mn.x1, mn.y1];
      // Kept inside the plot, so a handle near the edge does not cut its number off.
      const X = clamp(m.sx(right[0]) + 10, fr.L + 3, fr.R - 18);
      const Y = clamp(m.sy(right[1]) - 10, fr.T + 13, fr.B - 6);
      s += '<g class="flg-mlabel" pointer-events="none"><rect x="' + (X - 1).toFixed(1) + '" y="' + (Y - 10).toFixed(1)
        + '" width="16" height="15" rx="4" fill="' + col + '"/><text x="' + (X + 7).toFixed(1) + '" y="' + (Y + 1).toFixed(1)
        + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0b0d12">' + (i + 1) + '</text></g>';
    }
    return s;
  };

  /** Which manual line or handle is under a point, if any. */
  Grapher.prototype.manualHit = function (p) {
    const L = this._last;
    if (!L) return null;
    let best = null;
    this.doc.items.forEach((t) => {
      if (t.type !== 'table' || t.hidden || !t.manuals || !t.manuals.length) return;
      t.manuals.forEach((mn) => {
        const ax = L.m.sx(mn.x1), ay = L.m.sy(mn.y1);
        const bx = L.m.sx(mn.x2), by = L.m.sy(mn.y2);
        const da = Math.hypot(p.x - ax, p.y - ay), db = Math.hypot(p.x - bx, p.y - by);
        // Handles always beat a line body, so a handle on top of another line
        // can still be grabbed. Only the selected line shows handles, so only
        // its handles can be grabbed; on any other line that spot is just line.
        if (this._manSel === mn) {
          if (da <= 12 && (!best || da < best.d)) best = { t: t, mn: mn, which: 'a', d: da };
          if (db <= 12 && (!best || db < best.d)) best = { t: t, mn: mn, which: 'b', d: db };
        }
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const d = Math.abs((by - ay) * p.x - (bx - ax) * p.y + bx * ay - by * ax) / len;
        if (d <= 7 && (!best || d + 20 < best.d)) best = { t: t, mn: mn, which: 'line', d: d + 20 };
      });
    });
    return best;
  };

  Grapher.prototype.keyPointsFor = function (v) {
    const it = this.active ? this.item(this.active) : null;
    if (!it || it.type !== 'expr' || it.hidden) return [];
    const p = this.parsed(it);
    if (!p || p.kind !== 'fn') return [];
    const span = v.yHi - v.yLo;
    const key = it.id + '|' + it.src + '|' + v.xLo + '|' + v.xHi + '|' + v.yLo + '|' + v.yHi + '|'
      + JSON.stringify(this.scope) + '|' + this.doc.items.map((i) => (i.type === 'expr' && !i.hidden ? i.src : '')).join('¦');
    if (this._kpKey === key) return this._kp;
    let pts = keyPoints(p.fn, v.xLo, v.xHi, span);
    this.doc.items.forEach((o) => {
      if (o === it || o.hidden || o.type !== 'expr') return;
      const q = this.parsed(o);
      if (q && q.kind === 'fn') {
        intersections(p.fn, q.fn, v.xLo, v.xHi, span).forEach((c) => pts.push({ x: c.x, y: c.y, types: ['cross'] }));
      }
    });
    pts = pts.filter((q) => q.y >= v.yLo && q.y <= v.yHi).slice(0, 160);
    this._kpKey = key;
    this._kp = pts;
    return pts;
  };

  function kpLabel(p, span) {
    return '(' + fmtCoord(p.x, span) + ', ' + fmtCoord(p.y, span) + ')';
  }
  function kpKind(p) {
    return (p.types || []).map((t) => KP_NAMES[t] || t).join(' · ');
  }

  Grapher.prototype.svg = function (W, H, print, ink) {
    const d = this.doc;
    const K = inkOf(ink);
    if (print) PRINT = printStyles(K);
    const fr = this.frame(W, H, print);
    const v = this.viewFor(fr);
    const m = mapper(v, fr);
    if (!print) {
      this._last = { fr: fr, v: v, m: m, W: W, H: H };
      // How far the x-axis numbers reach up from the bottom, for the phone button stack.
      const st = this.$('Stage');
      if (st) {
        st.classList.toggle('is-tight', !!fr.box && W < 600);
        if (fr.box) st.style.setProperty('--flg-axis-gap', Math.round(H - fr.B + 22) + 'px');
      }
    }
    const c = (n) => cls(n, print);
    const clip = this.uid + (print ? 'P' : 'C');
    const at = this.axisTitles();
    const P = [];
    const spanY = v.yHi - v.yLo;

    P.push('<svg xmlns="http://www.w3.org/2000/svg" class="flg-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H
      + '" role="img" aria-label="' + esc(this.ariaLabel()) + '">');
    if (print) P.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" ' + c('flg-bgall') + '/>');
    P.push('<defs><clipPath id="' + clip + '"><rect x="' + fr.L + '" y="' + fr.T + '" width="' + fr.pw + '" height="' + fr.ph + '"/></clipPath></defs>');
    P.push('<rect x="' + fr.L + '" y="' + fr.T + '" width="' + fr.pw + '" height="' + fr.ph + '" ' + c('flg-plotbg') + '/>');

    const xStep = niceStep(v.xHi - v.xLo, Math.max(2, fr.pw / (print ? 110 : 96)));
    const yStep = d.win.square ? xStep : niceStep(spanY, Math.max(2, fr.ph / (print ? 80 : 64)));
    const xs = tickValues(v.xLo, v.xHi, xStep), ys = tickValues(v.yLo, v.yHi, yStep);

    if (d.win.grid) {
      if (!fr.box) {
        // Minor lines between the labelled ones, only while they are far enough apart to read.
        const sub = (s) => (Math.round(s / Math.pow(10, Math.floor(Math.log10(s)))) === 2 ? 4 : 5);
        const mx = xStep / sub(xStep), my = yStep / sub(yStep);
        if (mx * m.kx >= 9) tickValues(v.xLo, v.xHi, mx).forEach((t) => {
          const X = m.sx(t).toFixed(1);
          P.push('<line x1="' + X + '" y1="' + fr.T + '" x2="' + X + '" y2="' + fr.B + '" ' + c('flg-gmin') + '/>');
        });
        if (my * m.ky >= 9) tickValues(v.yLo, v.yHi, my).forEach((t) => {
          const Y = m.sy(t).toFixed(1);
          P.push('<line x1="' + fr.L + '" y1="' + Y + '" x2="' + fr.R + '" y2="' + Y + '" ' + c('flg-gmin') + '/>');
        });
      }
      xs.forEach((t) => {
        const X = m.sx(t).toFixed(1);
        P.push('<line x1="' + X + '" y1="' + fr.T + '" x2="' + X + '" y2="' + fr.B + '" ' + c('flg-gmaj') + '/>');
      });
      ys.forEach((t) => {
        const Y = m.sy(t).toFixed(1);
        P.push('<line x1="' + fr.L + '" y1="' + Y + '" x2="' + fr.R + '" y2="' + Y + '" ' + c('flg-gmaj') + '/>');
      });
    }

    if (fr.box) {
      /* On paper a 0 that falls on the edge of the plot gets its zero line too.
         Readings starting at x = 0 put the y-axis 0 on the frame's thin left
         edge, while y = 0 crossing the middle drew a heavy zero line, so the
         two 0 lines printed at different weights (Azfer, 2026-09-30). */
      const yz = print ? v.yLo <= 0 && v.yHi >= 0 : v.yLo < 0 && v.yHi > 0;
      const xz = print ? v.xLo <= 0 && v.xHi >= 0 : v.xLo < 0 && v.xHi > 0;
      if (yz) P.push('<line x1="' + fr.L + '" y1="' + m.sy(0) + '" x2="' + fr.R + '" y2="' + m.sy(0) + '" ' + c('flg-zero') + '/>');
      if (xz) P.push('<line x1="' + m.sx(0) + '" y1="' + fr.T + '" x2="' + m.sx(0) + '" y2="' + fr.B + '" ' + c('flg-zero') + '/>');
      P.push('<rect x="' + fr.L + '" y="' + fr.T + '" width="' + fr.pw + '" height="' + fr.ph + '" ' + c('flg-frame') + '/>');
      xs.forEach((t) => {
        const X = m.sx(t);
        P.push('<line x1="' + X + '" y1="' + fr.B + '" x2="' + X + '" y2="' + (fr.B + 5) + '" ' + c('flg-axis') + '/>');
        P.push('<text x="' + X + '" y="' + (fr.B + 19) + '" text-anchor="middle" ' + c('flg-tick') + '>' + fmtTick(t, xStep) + '</text>');
      });
      ys.forEach((t) => {
        const Y = m.sy(t);
        P.push('<line x1="' + (fr.L - 5) + '" y1="' + Y + '" x2="' + fr.L + '" y2="' + Y + '" ' + c('flg-axis') + '/>');
        P.push('<text x="' + (fr.L - 9) + '" y="' + (Y + 4) + '" text-anchor="end" ' + c('flg-tick') + '>' + fmtTick(t, yStep) + '</text>');
      });
    } else {
      /* Desmos-style: the axes run through the origin and the numbers ride
         along them, sliding to the edge when the origin is off screen. */
      const X0 = m.sx(0), Y0 = m.sy(0);
      if (v.yLo <= 0 && v.yHi >= 0) P.push('<line x1="' + fr.L + '" y1="' + Y0 + '" x2="' + fr.R + '" y2="' + Y0 + '" ' + c('flg-axis') + '/>');
      if (v.xLo <= 0 && v.xHi >= 0) P.push('<line x1="' + X0 + '" y1="' + fr.T + '" x2="' + X0 + '" y2="' + fr.B + '" ' + c('flg-axis') + '/>');
      const ly = clamp(Y0 + 17, fr.T + 16, fr.B - 7);
      xs.forEach((t) => {
        if (Math.abs(t) < xStep * 1e-6) return;
        const X = m.sx(t);
        if (X < fr.L + 14 || X > fr.R - 14) return;
        P.push('<text x="' + X.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" ' + c('flg-tick flg-halo') + '>' + fmtTick(t, xStep) + '</text>');
      });
      const right = X0 - 8 < fr.L + 34;
      const lx = right ? Math.max(X0 + 7, fr.L + 6) : Math.min(X0 - 7, fr.R - 6);
      ys.forEach((t) => {
        if (Math.abs(t) < yStep * 1e-6) return;
        const Y = m.sy(t);
        if (Y < fr.T + 12 || Y > fr.B - 10) return;
        P.push('<text x="' + lx.toFixed(1) + '" y="' + (Y + 4).toFixed(1) + '" text-anchor="' + (right ? 'start' : 'end') + '" '
          + c('flg-tick flg-halo') + '>' + fmtTick(t, yStep) + '</text>');
      });
      if (v.xLo < 0 && v.xHi > 0 && v.yLo < 0 && v.yHi > 0) {
        P.push('<text x="' + (X0 - 7) + '" y="' + (Y0 + 17) + '" text-anchor="end" ' + c('flg-tick flg-halo') + '>0</text>');
      }
      if (at.x) P.push('<text x="' + (fr.R - 10) + '" y="' + clamp(Y0 - 10, fr.T + 18, fr.B - 26) + '" text-anchor="end" ' + c('flg-axlabel flg-halo') + '>' + esc(at.x) + '</text>');
      if (at.y) P.push('<text x="' + clamp(X0 + 10, fr.L + 10, fr.R - 60) + '" y="' + (fr.T + (d.title ? 52 : 22)) + '" text-anchor="start" ' + c('flg-axlabel flg-halo') + '>' + esc(at.y) + '</text>');
    }

    P.push('<g clip-path="url(#' + clip + ')">');
    d.items.forEach((it) => {
      if (it.hidden) return;
      P.push(it.type === 'table' ? this.drawTable(it, m, v, fr, print) : this.drawExpr(it, m, v, fr));
    });
    if (!print) {
      this.keyPointsFor(v).forEach((p) => {
        P.push('<circle cx="' + m.sx(p.x).toFixed(1) + '" cy="' + m.sy(p.y).toFixed(1) + '" r="4.5" class="flg-kp"/>');
      });
    }
    this.pins.forEach((p) => {
      const X = m.sx(p.x), Y = m.sy(p.y);
      if (X < fr.L || X > fr.R || Y < fr.T || Y > fr.B) return;
      const text = kpLabel(p, spanY);
      const w = text.length * 6.9 + 14;
      const bx = clamp(X + 8, fr.L + 2, fr.R - w - 2), by = clamp(Y - 30, fr.T + 2, fr.B - 24);
      P.push('<circle cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="4.5" fill="' + (p.colour || '#64748b') + '" stroke="#fff" stroke-width="1.5"/>');
      P.push('<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + w.toFixed(1) + '" height="22" rx="6" ' + c('flg-pinbox') + '/>');
      P.push('<text x="' + (bx + 7).toFixed(1) + '" y="' + (by + 15).toFixed(1) + '" ' + c('flg-pint') + '>' + esc(text) + '</text>');
    });
    P.push('</g>');

    if (fr.box) {
      if (at.x) P.push('<text x="' + (fr.L + fr.pw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" ' + c('flg-axlabel') + '>' + esc(at.x) + '</text>');
      if (at.y) {
        const yy = fr.T + fr.ph / 2;
        P.push('<text x="16" y="' + yy + '" text-anchor="middle" transform="rotate(-90 16 ' + yy + ')" ' + c('flg-axlabel') + '>' + esc(at.y) + '</text>');
      }
    }
    if (d.title) {
      P.push('<text x="' + (fr.box ? fr.L + fr.pw / 2 : W / 2) + '" y="' + (fr.box ? 28 : 30) + '" text-anchor="middle" '
        + c(fr.box ? 'flg-title' : 'flg-title') + (fr.box ? '' : ' paint-order="stroke"') + '>' + esc(d.title) + '</text>');
    }
    // The key in a saved image follows the results card: shown when it is open, gone when it is collapsed.
    if (print && !this.resCollapsed) P.push(this.legendSVG(fr));
    P.push('</svg>');
    return print ? inkSVG(P.join(''), K, !!(ink && ink.mono)) : P.join('');
  };

  Grapher.prototype.drawExpr = function (it, m, v, fr) {
    const p = this.parsed(it);
    if (!p || p.error || p.kind === 'empty' || p.kind === 'def' || p.kind === 'value' || p.kind === 'list') return '';
    if (p.kind === 'series') {
      return this.seriesPairs(p.xName, p.yName).map((q) => '<circle cx="' + m.sx(q.x).toFixed(1) + '" cy="' + m.sy(q.y).toFixed(1)
        + '" r="4.6" fill="' + it.colour + '" stroke="rgba(0,0,0,.35)" stroke-width="1"/>').join('');
    }
    if (p.kind === 'regression') {
      const fit = this.regressionOf(it);
      if (!fit || !fit.fn) return '';
      let out = '';
      /* The data a regression fits is drawn with it when it is a list —
         a table draws its own points, a list has nowhere else to show. */
      if (!p.tableId) {
        this.seriesPairs(p.xName, p.yName, p.inline).forEach((q) => {
          out += '<circle cx="' + m.sx(q.x).toFixed(1) + '" cy="' + m.sy(q.y).toFixed(1) + '" r="4.2" fill="' + it.colour + '" fill-opacity=".55" stroke="' + it.colour + '" stroke-width="1"/>';
        });
      }
      out += curvePaths(fit.fn, m, v, fr, 'stroke="' + it.colour + '" stroke-width="2.5" stroke-linecap="round"' + (it.dash ? ' stroke-dasharray="8 6"' : ''));
      // Residuals, as Desmos's e₁: each reading's distance from the curve, around y = 0.
      if (it.showResiduals && fit.residuals) {
        const y0 = m.sy(0);
        if (y0 >= fr.T && y0 <= fr.B) {
          out += '<line x1="' + fr.L + '" y1="' + y0.toFixed(1) + '" x2="' + fr.R + '" y2="' + y0.toFixed(1) + '" stroke="' + it.colour + '" stroke-opacity=".35" stroke-width="1" stroke-dasharray="3 4"/>';
        }
        fit.residuals.forEach((q) => {
          if (!Number.isFinite(q.e)) return;
          out += '<circle class="flg-resid" cx="' + m.sx(q.x).toFixed(1) + '" cy="' + m.sy(q.e).toFixed(1) + '" r="4" fill="none" stroke="' + it.colour + '" stroke-width="1.8"/>';
        });
      }
      return out;
    }
    const on = this.active === it.id;
    const attrs = 'stroke="' + it.colour + '" stroke-width="' + (on ? 3.1 : 2.5) + '" stroke-linejoin="round" stroke-linecap="round"'
      + (it.dash ? ' stroke-dasharray="8 6"' : '');
    if (p.kind === 'vline') {
      const x = p.fx(0);
      if (!Number.isFinite(x)) return '';
      const X = m.sx(x).toFixed(1);
      return '<line x1="' + X + '" y1="' + fr.T + '" x2="' + X + '" y2="' + fr.B + '" ' + attrs + '/>';
    }
    if (p.kind === 'points') {
      return p.pts.map((q) => {
        const x = q.fx(0), y = q.fy(0);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return '';
        return '<circle cx="' + m.sx(x).toFixed(1) + '" cy="' + m.sy(y).toFixed(1) + '" r="5" fill="' + it.colour + '" stroke="rgba(0,0,0,.35)" stroke-width="1"/>';
      }).join('');
    }
    if (p.kind === 'implicit') {
      /* Hovering redraws the graph without moving it, so the last drawing
         is kept until the view, a slider or the style changes. */
      const key = [v.xLo, v.xHi, v.yLo, v.yHi, fr.pw, fr.ph, fr.L, fr.T, attrs, it.colour]
        .concat(p.params.map((k) => this.scope[k])).join('|');
      if (p._svg && p._svg.key === key) return p._svg.out;
      // A strict < or > leaves its edge out, so it is dashed, as on paper.
      const strict = (p.op === '<' || p.op === '>') && !it.dash;
      const out = implicitSVG(p.F, p.op, m, v, fr, it.colour, attrs + (strict ? ' stroke-dasharray="7 6"' : ''));
      p._svg = { key: key, out: out };
      return out;
    }
    return curvePaths(p.fn, m, v, fr, attrs);
  };

  Grapher.prototype.drawTable = function (t, m, v, fr, print) {
    const pts = tablePoints(t);
    let s = '';
    this.fitsFor(t, pts).forEach((f) => {
      if (!f.res || !f.res.fit || typeof f.res.fit.predict !== 'function') return;
      s += curvePaths(f.res.fit.predict, m, v, fr, 'stroke="' + lineColour(t, 'fit:' + f.kind, t.colour) + '" stroke-width="2.2" stroke-opacity=".92" stroke-linecap="round"'
        + (f.dash ? ' stroke-dasharray="' + f.dash + '"' : ''));
    });
    if (this.kind === 'data' && t.minmax && window.FluxLabFit) {
      const mm = window.FluxLabFit.minMaxGradient(pts);
      if (mm) {
        // Edge to edge like every other line, not stopping at the last error bar.
        const xLo = v.xLo, xHi = v.xHi;
        [[mm.steep, lineColour(t, 'mm:steep', STEEP)], [mm.shallow, lineColour(t, 'mm:shallow', SHALLOW)]].forEach((pair) => {
          const Ln = pair[0];
          const g = (Ln.y2 - Ln.y1) / (Ln.x2 - Ln.x1);
          const ya = Ln.y1 + g * (xLo - Ln.x1), yb = Ln.y1 + g * (xHi - Ln.x1);
          s += '<line x1="' + m.sx(xLo) + '" y1="' + m.sy(ya) + '" x2="' + m.sx(xHi) + '" y2="' + m.sy(yb)
            + '" stroke="' + pair[1] + '" stroke-width="1.6" stroke-dasharray="7 5"/>';
        });
      }
    }
    pts.forEach((p) => {
      const X = m.sx(p.x), Y = m.sy(p.y);
      const bar = 'stroke="' + t.colour + '" stroke-opacity=".8" stroke-width="1.4" fill="none"';
      if (p.dy > 0) {
        const y1 = m.sy(p.y - p.dy), y2 = m.sy(p.y + p.dy);
        s += '<path class="flg-ebar" d="M' + X + ' ' + y1 + 'V' + y2 + 'M' + (X - 4) + ' ' + y1 + 'h8M' + (X - 4) + ' ' + y2 + 'h8" ' + bar + '/>';
      }
      if (p.dx > 0) {
        const x1 = m.sx(p.x - p.dx), x2 = m.sx(p.x + p.dx);
        s += '<path class="flg-ebar" d="M' + x1 + ' ' + Y + 'H' + x2 + 'M' + x1 + ' ' + (Y - 4) + 'v8M' + x2 + ' ' + (Y - 4) + 'v8" ' + bar + '/>';
      }
      s += '<circle class="flg-pt" cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="4.2" fill="' + t.colour + '" stroke="rgba(0,0,0,.35)" stroke-width="1"/>';
    });
    // On top of the points, so its handles can always be grabbed.
    (t.manuals || []).forEach((mn, i) => { s += this.drawManual(t, mn, i, m, v, fr, print); });
    return s;
  };

  /** The key for an exported image — a PNG has no rail beside it. */
  Grapher.prototype.legendSVG = function (fr) {
    const lines = [];
    this.doc.items.forEach((it) => {
      if (it.hidden) return;
      if (it.type === 'expr') {
        const p = this.parsed(it);
        if (!p || p.error || p.kind === 'empty' || p.kind === 'value') return;
        const t = it.src.trim();
        if (p.kind === 'def') { lines.push({ text: t, bare: true }); return; }
        if (p.kind === 'regression') {
          const fit = this.regressionOf(it);
          if (!fit || !fit.values) return;
          lines.push({ colour: it.colour, text: t + '   (' + fit.names.map((n, i) => n + ' = ' + fmt(fit.values[i])).join(', ') + ', R² = ' + fmt(fit.r2) + ')', dash: it.dash });
          return;
        }
        lines.push({ colour: it.colour, text: /[=<>≤≥]|^\(/.test(t) ? t : 'y = ' + t, dash: it.dash });
      } else {
        const pts = tablePoints(it);
        if (!pts.length) return;
        lines.push({ colour: it.colour, text: it.name, dot: true });
        this.fitsFor(it, pts).forEach((f) => {
          if (!f.res || !f.res.fit) return;
          let text = f.name + ':  ' + f.res.fit.equation(fmt);
          const extra = [];
          // The ± only once the fit is weighted by the error bars, as in the results card.
          if (f.res.fit.weighted && f.res.fit.um != null && f.res.fit.m != null) extra.push('m = ' + fmtWithU(f.res.fit.m, f.res.fit.um));
          if (Number.isFinite(f.res.fit.r2)) extra.push('R² = ' + fmt(f.res.fit.r2));
          if (extra.length) text += '   (' + extra.join(', ') + ')';
          lines.push({ colour: lineColour(it, 'fit:' + f.kind, it.colour), text: text, dash: f.dash, fit: true });
        });
        (it.manuals || []).forEach((mn, i) => {
          // '1 0' draws solid, and marks the line so a black-and-white print can dash it.
          lines.push({ colour: manualColour(it, mn), text: manualName(it, i) + ':  ' + manualEq(manualLine(mn)), dash: '1 0', fit: true });
        });
        const spread = manualSpread(it);
        if (spread) lines.push({ text: 'From the manual lines:  m = ' + fmtWithU(spread.m, spread.um) + ',  c = ' + fmtWithU(spread.c, spread.uc), bare: true });
        if (it.minmax && window.FluxLabFit) {
          const mm = window.FluxLabFit.minMaxGradient(pts);
          if (mm) {
            const eqOf = (Ln) => { const g = (Ln.y2 - Ln.y1) / (Ln.x2 - Ln.x1); return manualEq({ m: g, c: Ln.y1 - g * Ln.x1 }); };
            lines.push({ colour: lineColour(it, 'mm:steep', STEEP), text: 'Steepest line:  ' + eqOf(mm.steep), dash: '7 5', fit: true });
            lines.push({ colour: lineColour(it, 'mm:shallow', SHALLOW), text: 'Shallowest line:  ' + eqOf(mm.shallow), dash: '7 5', fit: true });
            lines.push({ text: 'Gradient from the error bars:  m = ' + fmtWithU((mm.mMax + mm.mMin) / 2, mm.uncertainty), bare: true });
          }
        }
      }
    });
    // A slider's value is part of the equation — without it "a sin(x)" is not reproducible.
    const ps = Object.keys(this.doc.params).sort();
    if (ps.length) lines.push({ text: ps.map((k) => k + ' = ' + fmtCoord(this.doc.params[k].v, 1)).join(',   '), bare: true });
    if (!lines.length) return '';
    const w = Math.min(fr.pw - 20, Math.max.apply(null, lines.map((l) => l.text.length)) * 7.4 + 44);
    const h = lines.length * 22 + 12;
    const x = fr.L + 12, y = fr.T + 12;
    let s = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="6" ' + cls('flg-leg', true) + '/>';
    lines.forEach((l, i) => {
      const cy = y + 18 + i * 22;
      if (l.bare) s += '';
      else if (l.dot) s += '<circle cx="' + (x + 18) + '" cy="' + (cy - 4) + '" r="4.5" fill="' + l.colour + '"/>';
      else {
        const dash = l.fit ? l.dash : (l.dash ? '5 3' : '');
        s += '<line x1="' + (x + (l.fit ? 14 : 8)) + '" y1="' + (cy - 4) + '" x2="' + (x + 30) + '" y2="' + (cy - 4) + '" stroke="' + l.colour + '" stroke-width="2.5"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/>';
      }
      s += '<text x="' + (x + 36) + '" y="' + cy + '" ' + cls('flg-legt', true) + '>' + esc(l.text) + '</text>';
    });
    return s;
  };

  Grapher.prototype.ariaLabel = function () {
    const at = this.axisTitles();
    if (this.kind === 'functions') {
      const n = this.doc.items.filter((i) => i.type === 'expr' && i.src.trim()).length;
      return (this.doc.title ? this.doc.title + ': ' : '') + n + ' equation' + (n === 1 ? '' : 's');
    }
    return (this.doc.title || 'Graph') + ': ' + (at.y || 'y') + ' against ' + (at.x || 'x');
  };

  /* ── Results card (the numbers that go in the write-up) ─────────────── */

  /** One fit's numbers: every parameter, then R². The ± on each parameter is
      shown only once "weight by error bars" is on (Azfer, 2026-09-29): an
      unweighted line of best fit is reported as plain values, and the
      uncertainty comes from the error bars when the student asks for it. */
  function paramRows(f) {
    const rows = (f.params || []).map((p) => [p.name, f.weighted && p.u != null && p.u > 0 ? fmtWithU(p.value, p.u) : fmt(p.value)]);
    rows.push(['R²', fmt(f.r2)]);
    /* A weighted fit's ± comes from the error bars; χ²/ν says whether the bars
       and the line agree (≈ 1 good, ≫ 1 bars too small, ≪ 1 bars generous). */
    if (f.weighted && f.chi2nu != null && Number.isFinite(f.chi2nu)) rows.push(['χ²/ν', fmt(f.chi2nu)]);
    return rows;
  }
  /** The equation, then each number on its own line beneath it, every "="
      lined up — a list without the bullets (Azfer, 2026-09-30):

          y  = −25.75x
          m  = −25.75
          R² = 0.888

      The old table pushed the values to the card's far edge, away from
      their names. A two-column grid keeps name and value side by side. */
  function eqLine(eq, rows) {
    const cut = eq ? eq.indexOf(' = ') : -1;
    const head = cut > 0 ? [[eq.slice(0, cut), eq.slice(cut + 3)]] : [];
    // The space between the spans is ignored by the grid but kept in the text,
    // so a copied or read-aloud line says "m = −25.75", not "m= −25.75".
    const pairs = (k, v, cls) => '<span class="flg-rc-k' + cls + '">' + esc(k) + '</span> <span class="flg-rc-v' + cls + '">= ' + esc(v) + '</span> ';
    return '<div class="flg-rc-eq">'
      + (eq && cut <= 0 ? '<span class="flg-rc-whole">' + esc(eq) + '</span>' : '')
      + head.map((r) => pairs(r[0], r[1], ' flg-rc-eqrow')).join('')
      + rows.map((r) => pairs(r[0], r[1], '')).join('')
      + '</div>';
  }

  /** Gradient and intercept with uncertainty from two or more manual lines. */
  function manualSpread(t) {
    const ls = (t.manuals || []).map(manualLine).filter((l) => Number.isFinite(l.m) && Number.isFinite(l.c));
    if (ls.length < 2) return null;
    const ms = ls.map((l) => l.m), cs = ls.map((l) => l.c);
    const hi = Math.max.apply(null, ms), lo = Math.min.apply(null, ms);
    const chi = Math.max.apply(null, cs), clo = Math.min.apply(null, cs);
    return { m: (hi + lo) / 2, um: (hi - lo) / 2, c: (chi + clo) / 2, uc: (chi - clo) / 2 };
  }

  Grapher.prototype.resultsHTML = function () {
    const cards = [];
    this.doc.items.forEach((t) => {
      if (t.type !== 'table' || t.hidden) return;
      const pts = tablePoints(t);
      if (pts.length < 2) return;
      const fits = this.fitsFor(t, pts);
      const manuals = t.manuals || [];
      if (!fits.length && !manuals.length && !t.minmax) return;
      let body = '';
      fits.forEach((f) => {
        body += '<div class="flg-rc-fit">' + dashSample(lineColour(t, 'fit:' + f.kind, t.colour), f.dash) + '<span>' + esc(f.name) + '</span>'
          + (f.form ? '<span class="flg-rc-form">' + esc(f.form) + '</span>' : '') + '</div>';
        if (!f.res || f.res.error) { body += '<div class="flg-rc-err">' + esc(f.res ? f.res.error : 'No fit.') + '</div>'; return; }
        body += eqLine(f.res.fit.equation(fmt), paramRows(f.res.fit));
        if (f.note) body += '<div class="flg-rc-note">' + esc(f.note) + '</div>';
      });
      manuals.forEach((mn, i) => {
        const ml = manualLine(mn);
        let ss = 0;
        pts.forEach((p) => { ss += Math.pow(p.y - ml.predict(p.x), 2); });
        body += '<div class="flg-rc-fit">' + dashSample(manualColour(t, mn), '') + '<span>' + esc(manualName(t, i)) + '</span></div>'
          + eqLine(manualEq(ml), [['m', fmt(ml.m)], ['c', fmt(ml.c)], ['RMSE', fmt(Math.sqrt(ss / pts.length))]]);
      });
      const spread = manualSpread(t);
      if (spread) {
        // The by-hand version of max/min: the gradient is the middle of your
        // steepest and shallowest lines, give or take half the gap between them.
        body += '<div class="flg-rc-fit"><span>From your manual lines</span></div>'
          + eqLine('', [['m', fmtWithU(spread.m, spread.um)], ['c', fmtWithU(spread.c, spread.uc)]]);
      }
      if (t.minmax && window.FluxLabFit) {
        const mm = window.FluxLabFit.minMaxGradient(pts);
        body += '<div class="flg-rc-fit">' + dashSample(lineColour(t, 'mm:steep', STEEP), '7 5') + dashSample(lineColour(t, 'mm:shallow', SHALLOW), '7 5') + '<span>Max / min gradient</span></div>';
        body += mm
          ? eqLine('', [['m max', fmt(mm.mMax)], ['m min', fmt(mm.mMin)], ['m (bars)', fmtWithU((mm.mMax + mm.mMin) / 2, mm.uncertainty)]])
          : '<div class="flg-rc-err">Needs error bars on the first and last points, with x bars that do not overlap.</div>';
      }
      cards.push('<div class="flg-rc"><div class="flg-rc-h"><i style="background:' + t.colour + '"></i><span>' + esc(t.name) + '</span></div>' + body + '</div>');
    });
    if (!cards.length) return '';
    return '<div class="flg-rc-bar"><button type="button" class="flg-rc-btn" data-rescopy title="Copy the numbers" aria-label="Copy the numbers">' + ICON.copy + '</button>'
      + '<button type="button" class="flg-rc-btn" data-restoggle title="' + (this.resCollapsed ? 'Show the results — saved images include them' : 'Hide the results — saved images leave them out too') + '" aria-label="Show or hide the results">'
      + (this.resCollapsed ? ICON.plus : ICON.minus) + '</button></div>'
      + (this.resCollapsed ? '' : cards.join(''));
  };

  Grapher.prototype.renderResults = function () {
    const box = this.$('Res');
    if (!box) return;
    const html = this.resultsHTML();
    if (html !== this._resHTML) {
      this._resHTML = html;
      box.innerHTML = html;
      box.hidden = !html;
    }
    const L = this._last;
    if (L && !this.resPos) { box.style.left = (L.fr.L + 12) + 'px'; box.style.top = (L.fr.T + 12) + 'px'; }
  };

  /* ── Pointer interaction on the plot ─────────────────────────────────── */

  Grapher.prototype.attachStage = function () {
    const self = this, stage = this.$('Stage'), plot = this.$('Plot');
    const pts = new Map();
    let moved = 0, downAt = null;

    const pos = (e) => {
      const r = plot.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    let dragLine = null;   // a manual line being moved: { t, mn, which }

    plot.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try { plot.setPointerCapture(e.pointerId); } catch (err) {}
      pts.set(e.pointerId, pos(e));
      moved = 0;
      downAt = pos(e);
      dragLine = pts.size === 1 ? self.manualHit(downAt) : null;
      // Pressing a manual line selects it, which brings up its handles.
      if (dragLine && self._manSel !== dragLine.mn) { self._manSel = dragLine.mn; self.draw(); }
      stage.classList.add('is-grabbing');
      self.hideTrace();
    });

    plot.addEventListener('pointermove', (e) => {
      const p = pos(e);
      if (!pts.has(e.pointerId)) {
        const over = self.manualHit(p);
        plot.style.cursor = over ? (over.which === 'line' ? 'move' : 'grab') : '';
        if (!over) self.hover(p); else self.hideTrace();
        return;
      }
      const prev = pts.get(e.pointerId);
      if (dragLine && pts.size === 1 && self._last) {
        const M = self._last.m, mn = dragLine.mn;
        moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
        pts.set(e.pointerId, p);
        if (dragLine.which === 'line') {
          const ddx = M.ix(p.x) - M.ix(prev.x), ddy = M.iy(p.y) - M.iy(prev.y);
          mn.x1 += ddx; mn.x2 += ddx; mn.y1 += ddy; mn.y2 += ddy;
        } else {
          const X = M.ix(p.x), Y = M.iy(p.y);
          const other = dragLine.which === 'a' ? mn.x2 : mn.x1;
          // A handle cannot land on its partner's x — the line would turn vertical.
          if (Math.abs(M.sx(X) - M.sx(other)) > 4) {
            if (dragLine.which === 'a') { mn.x1 = X; mn.y1 = Y; } else { mn.x2 = X; mn.y2 = Y; }
          }
        }
        self._resHTML = null;
        self.draw();
        return;
      }
      if (pts.size === 1) {
        const dx = p.x - prev.x, dy = p.y - prev.y;
        moved += Math.abs(dx) + Math.abs(dy);
        pts.set(e.pointerId, p);
        if (moved > 3) self.panBy(dx, dy);
      } else if (pts.size === 2) {
        const other = Array.from(pts.entries()).find((kv) => kv[0] !== e.pointerId)[1];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(p.x - other.x, p.y - other.y);
        pts.set(e.pointerId, p);
        moved += 10;
        if (before > 4 && after > 4) {
          self.zoomAt((p.x + other.x) / 2, (p.y + other.y) / 2, before / after);
        }
      }
    });

    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (dragLine && !pts.size) {
        if (moved > 0) { self.touch(); self.renderTfoot(dragLine.t); }
        dragLine = null;
        stage.classList.remove('is-grabbing');
        downAt = null;
        return;
      }
      if (!pts.size) {
        stage.classList.remove('is-grabbing');
        if (moved <= 3 && downAt && e.type === 'pointerup') {
          // A click off every manual line puts the handles away; panning does not.
          if (self._manSel) { self._manSel = null; self.draw(); }
          self.clickAt(downAt);
        }
        downAt = null;
      }
    };
    // So does clicking anywhere outside the graph — the table, a button, the page.
    this._manOff = (e) => {
      if (!self._manSel || plot.contains(e.target)) return;
      self._manSel = null;
      self.draw();
    };
    document.addEventListener('pointerdown', this._manOff, true);
    plot.addEventListener('pointerup', end);
    plot.addEventListener('pointercancel', end);
    plot.addEventListener('pointerleave', () => { if (!pts.size) self.hideTrace(); });

    plot.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pos(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      self.zoomAt(p.x, p.y, Math.exp(clamp(dy, -120, 120) * 0.0022));
    }, { passive: false });

    // The results card: dragged by its body, with copy and collapse buttons.
    const res = this.$('Res');
    if (res) {
      res.addEventListener('click', (e) => {
        if (e.target.closest('[data-rescopy]')) self.copyNumbers();
        else if (e.target.closest('[data-restoggle]')) { self.resCollapsed = !self.resCollapsed; self._resHTML = null; self.renderResults(); }
      });
      let drag = null;
      res.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        drag = { x: e.clientX, y: e.clientY, l: res.offsetLeft, t: res.offsetTop };
        try { res.setPointerCapture(e.pointerId); } catch (err) {}
        res.classList.add('is-dragging');
      });
      res.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const l = clamp(drag.l + e.clientX - drag.x, 0, Math.max(0, stage.clientWidth - res.offsetWidth));
        const t = clamp(drag.t + e.clientY - drag.y, 0, Math.max(0, stage.clientHeight - res.offsetHeight));
        res.style.left = l + 'px';
        res.style.top = t + 'px';
        self.resPos = { l: l, t: t };
      });
      const stop = () => { drag = null; res.classList.remove('is-dragging'); };
      res.addEventListener('pointerup', stop);
      res.addEventListener('pointercancel', stop);
    }

    if (typeof ResizeObserver === 'function') {
      this._ro = new ResizeObserver(() => self.draw());
      this._ro.observe(plot);
    } else {
      this._onResize = () => self.draw();
      window.addEventListener('resize', this._onResize);
    }
  };

  /** What is under the pointer: a key point, a curve, or a reading. */
  Grapher.prototype.pick = function (p) {
    const L = this._last;
    if (!L) return null;
    const m = L.m, v = L.v, span = v.yHi - v.yLo;
    const x = m.ix(p.x);
    let best = null;
    const consider = (cand) => { if (!best || cand.d < best.d) best = cand; };

    this.keyPointsFor(v).forEach((k) => {
      const d = Math.hypot(m.sx(k.x) - p.x, m.sy(k.y) - p.y);
      if (d <= 11) consider({ d: d - 6, kind: 'kp', x: k.x, y: k.y, types: k.types, item: this.active });
    });
    this.doc.items.forEach((it) => {
      if (it.hidden) return;
      if (it.type === 'table') {
        const tp = tablePoints(it);
        tp.forEach((q) => {
          const d = Math.hypot(m.sx(q.x) - p.x, m.sy(q.y) - p.y);
          if (d <= 10) consider({ d: d - 3, kind: 'reading', x: q.x, y: q.y, dx: q.dx, dy: q.dy, item: it.id, colour: it.colour });
        });
        const curves = this.fitsFor(it, tp).filter((f) => f.res && f.res.fit && f.res.fit.predict).map((f) => f.res.fit.predict);
        (it.manuals || []).forEach((mn) => curves.push(manualLine(mn).predict));
        curves.forEach((fn) => {
          const y = fn(x);
          if (!Number.isFinite(y)) return;
          const d = Math.abs(m.sy(y) - p.y);
          if (d <= 12) consider({ d: d, kind: 'curve', x: x, y: y, item: it.id, colour: it.colour, fn: fn });
        });
        return;
      }
      const q = this.parsed(it);
      if (!q || q.error) return;
      if (q.kind === 'regression') {
        const fit = this.regressionOf(it);
        if (!fit || !fit.fn) return;
        const y = fit.fn(x);
        if (!Number.isFinite(y)) return;
        const d = Math.abs(m.sy(y) - p.y);
        if (d <= 14) consider({ d: d, kind: 'curve', x: x, y: y, item: it.id, colour: it.colour, fn: fit.fn });
        return;
      }
      if (q.kind === 'fn') {
        const y = q.fn(x);
        if (!Number.isFinite(y)) return;
        const d = Math.abs(m.sy(y) - p.y);
        if (d <= 14) consider({ d: d, kind: 'curve', x: x, y: y, item: it.id, colour: it.colour, fn: q.fn });
      } else if (q.kind === 'points') {
        q.pts.forEach((pp) => {
          const px = pp.fx(0), py = pp.fy(0);
          const d = Math.hypot(m.sx(px) - p.x, m.sy(py) - p.y);
          if (d <= 10) consider({ d: d, kind: 'reading', x: px, y: py, dx: 0, dy: 0, item: it.id, colour: it.colour });
        });
      } else if (q.kind === 'vline') {
        const vx = q.fx(0);
        const d = Math.abs(m.sx(vx) - p.x);
        if (d <= 10) consider({ d: d, kind: 'curve', x: vx, y: m.iy(p.y), item: it.id, colour: it.colour });
      }
    });
    if (best) best.span = span;
    return best;
  };

  Grapher.prototype.hover = function (p) {
    const hit = this.pick(p);
    if (!hit) { this.hideTrace(); return; }
    const L = this._last, trace = this.$('Trace');
    if (!trace || !L) return;
    let text;
    if (hit.kind === 'reading' && (hit.dx || hit.dy)) {
      text = '(' + (hit.dx ? fmtWithU(hit.x, hit.dx) : fmtCoord(hit.x, hit.span)) + ', '
        + (hit.dy ? fmtWithU(hit.y, hit.dy) : fmtCoord(hit.y, hit.span)) + ')';
    } else text = kpLabel(hit, hit.span);
    let kind = hit.kind === 'kp' ? kpKind(hit) : '';
    /* The gradient under the cursor — the tangent Graphical Analysis draws,
       as a number. A rate of change is often the thing a practical is after. */
    if (hit.kind === 'curve' && hit.fn) {
      const h = (L.v.xHi - L.v.xLo) * 1e-6;
      const g = (hit.fn(hit.x + h) - hit.fn(hit.x - h)) / (2 * h);
      if (Number.isFinite(g)) kind = 'slope ' + fmtCoord(g, 1e-3);
    }
    const X = L.m.sx(hit.x), Y = L.m.sy(hit.y);
    trace.hidden = false;
    trace.style.left = X + 'px';
    trace.style.top = Y + 'px';
    trace.style.setProperty('--c', hit.kind === 'kp' ? '#94a3b8' : (hit.colour || '#00c2ff'));
    trace.querySelector('span').innerHTML = esc(text) + (kind ? '<em>' + esc(kind) + '</em>' : '');
    trace.classList.toggle('is-flip', X > L.fr.R - 180);
    trace.classList.toggle('is-below', Y < L.fr.T + 50);
  };
  Grapher.prototype.hideTrace = function () {
    const t = this.$('Trace');
    if (t) t.hidden = true;
  };

  /** A click that did not drag: pin a key point, or pick a curve to inspect. */
  Grapher.prototype.clickAt = function (p) {
    const hit = this.pick(p);
    if (hit && hit.kind === 'kp') {
      const i = this.pins.findIndex((q) => Math.abs(q.x - hit.x) < 1e-12 && Math.abs(q.y - hit.y) < 1e-12);
      if (i >= 0) this.pins.splice(i, 1);
      else {
        const it = this.item(hit.item);
        this.pins.push({ x: hit.x, y: hit.y, item: hit.item, colour: it ? it.colour : null });
      }
      this.draw();
      return;
    }
    if (hit && hit.kind === 'curve') {
      const it = this.item(hit.item);
      if (it && it.type === 'expr') { this.setActive(it.id); return; }
    }
    if (!hit && this.active) this.setActive(null);
  };

  /* ── Output ─────────────────────────────────────────────────────────── */

  /* ── Saving an image ──────────────────────────────────────────────────
     The image goes straight into a lab report, and a report graph with no
     title or unnamed axes loses marks — putting that right meant coming back,
     fixing the graph and exporting all over again. So the image is only made
     once the graph has a title and both axes have names, and after a look at
     a preview of exactly what will be saved plus three quick checks. Every
     time, on purpose: the one time it is skipped is the time it is wrong. */
  const GENERIC_AXIS = /^[xy]\d*$/i;
  Grapher.prototype.exportPNG = function () { return this.exportCheck(); };

  Grapher.prototype.exportCheck = function () {
    if (document.querySelector('.fgx-back')) return null;
    const self = this, d = this.doc, data = this.kind === 'data';
    const was = { title: d.title, xLabel: d.xLabel, xUnit: d.xUnit, yLabel: d.yLabel, yUnit: d.yUnit };
    // Start from what the graph already says. A named table column counts as
    // an axis name; the default "x" / "y1" does not, so it has to be typed.
    let xn = d.xLabel, xu = d.xUnit, yn = d.yLabel, yu = d.yUnit;
    if (data) {
      const t = d.items.find((i) => i.type === 'table' && !i.hidden);
      if (t) {
        const cx = t.cols.find((c) => c.id === t.xCol), cy = t.cols.find((c) => c.id === t.yCol);
        if (!xn && cx && !GENERIC_AXIS.test(cx.name || '')) { xn = cx.name; if (!xu) xu = cx.unit || ''; }
        if (!yn && cy && !GENERIC_AXIS.test(cy.name || '')) { yn = cy.name; if (!yu) yu = cy.unit || ''; }
      }
    }
    const field = (k, label, val, ph, max, req) => '<label class="fgc-f fgx-f"><span>' + label + (req ? ' <b class="fgx-req">required</b>' : '') + '</span>'
      + '<input name="' + k + '" maxlength="' + max + '" value="' + esc(val || '') + '" placeholder="' + esc(ph) + '"' + (req ? ' required' : '') + '></label>';
    const check = (k, text) => '<label class="fgx-check"><input type="checkbox" name="' + k + '"><span>' + text + '</span></label>';
    const back = document.createElement('div');
    back.className = 'fgc-back fgx-back';
    back.innerHTML = '<div class="fgc-sheet fgx-sheet" role="dialog" aria-modal="true" aria-labelledby="fgxHead">'
      + '<button type="button" class="fgc-x" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>'
      + '<h2 class="fgc-h" id="fgxHead">Before you save the image</h2>'
      + '<p class="fgx-sub">Check it now so you don’t have to redo it later. Every image needs a title and both axis names.</p>'
      + '<div class="fgx-preview"><img alt="Preview of the image that will be saved"></div>'
      + '<form class="fgx-form" novalidate>'
      +   field('title', 'Title', d.title, data ? 'e.g. Extension of a spring against load' : 'e.g. y = x² and its tangent at x = 1', 120, true)
      +   '<div class="fgx-row">' + field('xLabel', 'x-axis name', xn, data ? 'e.g. Load' : 'e.g. x', 40, true) + field('xUnit', 'Unit', supUnit(xu), data ? 'e.g. N' : 'optional', 20, false) + '</div>'
      +   '<div class="fgx-row">' + field('yLabel', 'y-axis name', yn, data ? 'e.g. Extension' : 'e.g. y', 40, true) + field('yUnit', 'Unit', supUnit(yu), data ? 'e.g. cm' : 'optional', 20, false) + '</div>'
      +   '<fieldset class="fgx-bg"><legend>Background</legend><div class="fgx-seg" role="radiogroup" aria-label="Background">'
      +     [['white', 'White'], ['planner', 'Planner'], ['black', 'Black']].map((b) => '<label class="fgx-bgopt"><input type="radio" name="bg" value="' + b[0] + '"'
      +       (b[0] === imgBg() ? ' checked' : '') + '><span><i class="fgx-sw fgx-sw--' + b[0] + '" aria-hidden="true"></i>' + b[1] + '</span></label>').join('')
      +   '</div></fieldset>'
      +   '<fieldset class="fgx-checks"><legend>Double-check</legend>'
      +     check('c1', 'The title, axis names and units are right')
      +     check('c2', data ? 'Every reading is in, with its uncertainty' : 'Every equation I need is on the graph')
      +     check('c3', 'The lines are the ones I want, and the key is showing or hidden the way I want')
      +   '</fieldset>'
      +   '<p class="fgx-missing" aria-live="polite"></p>'
      +   '<button type="submit" class="fgc-btn fgx-go" disabled>Save image</button>'
      + '</form></div>';
    document.body.appendChild(back);
    const box = back.firstChild, form = box.querySelector('form');
    const img = box.querySelector('.fgx-preview img');
    const go = box.querySelector('.fgx-go'), missing = box.querySelector('.fgx-missing');
    const prevFocus = document.activeElement;
    let url = null, previewT = 0, saved = false, closed = false;

    const values = () => {
      const v = {};
      ['title', 'xLabel', 'xUnit', 'yLabel', 'yUnit'].forEach((k) => { v[k] = form.elements[k].value.trim(); });
      return v;
    };
    const chosenBg = () => { const r = form.querySelector('input[name="bg"]:checked'); return r ? r.value : 'white'; };
    const apply = (v) => { Object.keys(v).forEach((k) => { d[k] = v[k].slice(0, 120); }); };
    const preview = () => {
      clearTimeout(previewT);
      previewT = setTimeout(() => {
        const cur = values();
        const keep = { title: d.title, xLabel: d.xLabel, xUnit: d.xUnit, yLabel: d.yLabel, yUnit: d.yUnit };
        apply(cur);
        let svg = '';
        try { svg = self.svg(1600, 1000, true, { bg: chosenBg() }); } catch (e) {}
        apply(keep);
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
        img.src = url;
      }, 120);
    };
    const validate = () => {
      const v = values();
      const need = [];
      if (!v.title) need.push('a title');
      if (!v.xLabel) need.push('the x-axis name');
      if (!v.yLabel) need.push('the y-axis name');
      const unticked = ['c1', 'c2', 'c3'].filter((k) => !form.elements[k].checked).length;
      if (unticked) need.push(unticked === 3 ? 'the three checks' : unticked === 1 ? 'one more check' : unticked + ' more checks');
      go.disabled = need.length > 0;
      missing.textContent = need.length ? 'Still needed: ' + need.join(', ') + '.' : '';
      ['title', 'xLabel', 'yLabel'].forEach((k) => form.elements[k].classList.toggle('is-empty', !v[k]));
    };
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(previewT);
      document.removeEventListener('keydown', onKey, true);
      back.classList.add('is-out');
      setTimeout(() => { if (back.parentNode) back.parentNode.removeChild(back); if (url) URL.revokeObjectURL(url); }, 160);
      if (!saved) apply(was);
      if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) {} }
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    form.addEventListener('input', (e) => {
      if (e.target.name === 'xUnit' || e.target.name === 'yUnit') liveSupUnit(e.target, e);
      validate(); preview();
    });
    form.addEventListener('change', (e) => {
      if (e.target.name !== 'bg') return;
      writeJSON(IMG_BG_KEY, e.target.value);
      preview();
    });
    form.addEventListener('change', validate);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      validate();
      if (go.disabled) return;
      // What was typed here is part of the graph now, so the window panel,
      // the saved copy and the next image all agree with the one just made.
      apply(values());
      saved = true;
      self.touch();
      self.draw();
      if (self._winEl) closePop();
      self._downloadPNG({ bg: chosenBg() });
      close();
    });
    validate();
    preview();
    const first = ['title', 'xLabel', 'yLabel'].map((k) => form.elements[k]).find((i) => !i.value.trim());
    (first || form.elements.c1).focus();
    return back;
  };

  /* ── Printing ──────────────────────────────────────────────────────
     A graph printed from the browser used to be the screen's dark drawing,
     which on paper came out as faint grey lines and near-invisible numbers.
     Printing now lays out the white, print-weight drawing on its own page,
     after asking one question: is the printer black and white? If it is,
     every line and point prints black, told apart by its dashes. */
  Grapher.prototype.printMenu = function (anchor) {
    const mono = readJSON(PRINT_KEY, false) === true;
    const H = window.FluxHub;
    // A home-screen app on an iPhone or iPad cannot print (see FluxHub.canPrint):
    // the image is made ahead, while the menu is open, so the tap on Print can
    // open the Share sheet straight away — Safari refuses it after a wait.
    const viaShare = !!(H && H.canPrint && !H.canPrint());
    let ready = null, making = null;
    const prepare = () => {
      ready = null;
      const m = readJSON(PRINT_KEY, false) === true;
      making = this.pngBlob(2400, 1600, { bg: 'white', mono: m }).then((b) => { ready = b; return b; }, () => null);
    };
    if (viaShare) prepare();
    const html = '<div class="flg-printmenu"><div class="flg-pm-h">Print</div>'
      + '<p class="flg-pm-q">Does your printer only print in black and white?</p>'
      + '<div class="flg-pm-seg" role="radiogroup" aria-label="Printer">'
      + '<button type="button" role="radio" data-pmono="0" aria-checked="' + !mono + '">No, colour</button>'
      + '<button type="button" role="radio" data-pmono="1" aria-checked="' + mono + '">Yes, black &amp; white</button></div>'
      + '<p class="flg-pm-note">Black &amp; white prints every line and point in black, each line with its own dashes.</p>'
      + (viaShare ? '<p class="flg-pm-note flg-pm-share">On your phone this opens the Share menu: choose <b>Print</b> there.</p>' : '')
      + '<button type="button" class="flg-pm-go" data-pgo>Print</button></div>';
    openPop(anchor, html, (el) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pmono]');
        if (b) {
          writeJSON(PRINT_KEY, b.dataset.pmono === '1');
          el.querySelectorAll('[data-pmono]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
          if (viaShare) prepare();
          return;
        }
        if (!e.target.closest('[data-pgo]')) return;
        if (!viaShare) { closePop(); this.printGraph(readJSON(PRINT_KEY, false) === true); return; }
        closePop();
        const name = this.fileName() + '.png', title = this.doc.title || 'Graph';
        const done = (r) => { if (r === 'saved') toast('Saved as an image. Open it and use Share, then Print.', 'success'); };
        if (ready) H.printImage(ready, name, title).then(done);
        else making.then((blob) => { if (blob) H.printImage(blob, name, title).then(done); else toast('Could not make the page to print.', 'error'); });
      });
    });
  };
  /** Lay the print-weight drawing out on its own page, print it, tidy up. */
  Grapher.prototype.preparePrint = function (mono) {
    let sheet = document.getElementById('flgPrintSheet');
    if (!sheet) { sheet = document.createElement('div'); sheet.id = 'flgPrintSheet'; document.body.appendChild(sheet); }
    sheet.innerHTML = '<div class="flg-print-mark"><img src="public/flux-planner-logo.png" alt="" width="18" height="18"><span>Flux Grapher</span></div>'
      + this.svg(1500, 1000, true, { bg: 'white', mono: !!mono });
    document.documentElement.classList.add('flg-printing');
  };
  Grapher.prototype.printGraph = function (mono) {
    this.preparePrint(mono);
    const done = () => {
      window.removeEventListener('afterprint', done);
      document.documentElement.classList.remove('flg-printing');
      const sheet = document.getElementById('flgPrintSheet');
      if (sheet) sheet.innerHTML = '';
    };
    window.addEventListener('afterprint', done);
    // Safari can return from print() before afterprint; the class does no harm meanwhile.
    try { window.print(); } catch (e) { done(); }
  };

  Grapher.prototype.fileName = function () {
    return (this.doc.title || (this.kind === 'data' ? 'graph' : 'functions'))
      .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'graph';
  };
  /** The exported drawing as a PNG, on its background. */
  Grapher.prototype.pngBlob = function (W, H, ink) {
    const svg = this.svg(W, H, true, ink);
    const bgFill = inkOf(ink).bg;
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      const img = new Image();
      img.onload = function () {
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = bgFill;
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        URL.revokeObjectURL(url);
        if (window.FluxHub && window.FluxHub.markCanvas) window.FluxHub.markCanvas(cv);
        cv.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png');
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('svg')); };
      img.src = url;
    });
  };

  Grapher.prototype._downloadPNG = function (ink) {
    const name = this.fileName();
    const svg = this.svg(1600, 1000, true, ink);
    this.pngBlob(1600, 1000, ink).then(function (b) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = name + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
      toast('Image saved.', 'success');
    }, function () { toast('Could not turn the graph into an image.', 'error'); });
    return svg;
  };

  Grapher.prototype.copyNumbers = function () {
    const lines = [];
    const at = this.axisTitles();
    if (this.doc.title) lines.push(this.doc.title);
    if (at.x || at.y) lines.push((at.y || 'y') + ' against ' + (at.x || 'x'));
    let fits = 0;
    this.doc.items.forEach((t) => {
      if (t.type !== 'table' || t.hidden) return;
      const pts = tablePoints(t);
      this.fitsFor(t, pts).forEach((fx) => {
        if (!fx.res || !fx.res.fit) return;
        fits++;
        const f = fx.res.fit;
        lines.push('', t.name + ' — ' + fx.name + ': ' + f.equation(fmt));
        paramRows(f).forEach((r) => lines.push(r[0] + ' = ' + r[1]));
      });
      (t.manuals || []).forEach((mn, i) => {
        fits++;
        lines.push('', t.name + ' — ' + manualName(t, i).toLowerCase() + ': ' + manualEq(manualLine(mn)));
      });
      const spread = manualSpread(t);
      if (spread) lines.push('Gradient from the manual lines: ' + fmtWithU(spread.m, spread.um));
      if (t.minmax && window.FluxLabFit) {
        const mm = window.FluxLabFit.minMaxGradient(pts);
        if (mm) { fits++; lines.push('Gradient from the error bars: ' + fmtWithU((mm.mMax + mm.mMin) / 2, mm.uncertainty)); }
      }
    });
    if (!fits) { toast('Add readings and a fit first.', 'warning'); return; }
    const text = lines.join('\n').trim();
    const ok = () => toast('Copied — paste it into your report.', 'success');
    const bad = () => toast('Could not reach the clipboard.', 'error');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, bad);
      else bad();
    } catch (e) { bad(); }
  };

  /* ── Saving and loading (flux-grapher-cloud.js calls these) ─────────── */

  Grapher.prototype.suggestedTitle = function () {
    if (this.doc.title.trim()) return this.doc.title.trim().slice(0, 120);
    if (this.kind === 'functions') {
      const first = this.doc.items.find((i) => i.type === 'expr' && i.src.trim());
      return first ? ('y = ' + first.src.trim().replace(/^y\s*=\s*/i, '')).slice(0, 120) : 'Untitled graph';
    }
    const at = this.axisTitles();
    if (at.x && at.y && at.x !== 'x' && at.y !== 'y') return (at.y + ' against ' + at.x).slice(0, 120);
    const t = this.doc.items.find((i) => i.type === 'table');
    return t ? t.name : 'Untitled graph';
  };

  Grapher.prototype.getDoc = function () {
    return { kind: this.kind, title: this.suggestedTitle(), payload: JSON.parse(JSON.stringify(this.doc)) };
  };

  Grapher.prototype.loadDoc = function (payload, cloud) {
    this.stopPlay();
    closePop();
    this.doc = normaliseDoc(payload, this.kind);
    this.cache.clear();
    this.pins = [];
    this.cloud = cloud && cloud.id ? { id: cloud.id, title: str(cloud.title, 120) } : null;
    this.syncScope();
    this.syncParams();
    const first = this.doc.items.find((i) => i.type === 'expr' && !i.hidden);
    this.active = this.kind === 'functions' && first ? first.id : null;
    this.renderItems();
    this.renderParams();
    this._resHTML = null;
    this._kpKey = null;
    this.dirty = false;
    clearTimeout(this._histT);
    this.undoStack = [];
    this.redoStack = [];
    this._snap = JSON.stringify(this.doc);
    this.paintHistory();
    this.persistLocal();
    this.draw();
  };

  Grapher.prototype.markSaved = function (cloud) {
    if (cloud && cloud.id) this.cloud = { id: cloud.id, title: str(cloud.title, 120) };
    this.dirty = false;
    this._savedDoc = JSON.stringify(this.doc);
    this.persistLocal();
    this.emit('saved');
  };

  /** The saved graph this one came from has been deleted: stop treating it as
   *  that graph, so the next Save asks for a name and makes a new one instead
   *  of quietly bringing the deleted one back. The drawing stays on screen. */
  Grapher.prototype.forgetCloud = function (id, title) {
    if (!this.cloud || this.cloud.id !== id) return false;
    const name = title || this.cloud.title;
    this.cloud = null;
    this.persistLocal();
    toast('"' + name + '" was deleted, so what is on screen is no longer saved. Save makes a new copy.', 'info');
    return true;
  };

  /** Unsaved work means the graph differs from the saved copy, not that something was clicked since. */
  Grapher.prototype.isDirty = function () { return this.dirty && JSON.stringify(this.doc) !== this._savedDoc; };

  Grapher.prototype.snapshot = function () {
    return { doc: JSON.parse(JSON.stringify(this.doc)), cloud: this.cloud, dirty: this.isDirty(), saved: this._savedDoc };
  };
  Grapher.prototype.restore = function (s) {
    if (!s) return;
    this.loadDoc(s.doc, s.cloud);
    this.dirty = !!s.dirty;
    this._savedDoc = s.saved;
  };

  /** `discard`: the stored copy has moved on without this one, so leave it be. */
  Grapher.prototype.destroy = function (discard) {
    this.stopPlay();
    closePop();
    clearTimeout(this._saveT);
    clearTimeout(this._histT);
    if (this._onKey) document.removeEventListener('keydown', this._onKey);
    if (this._manOff) document.removeEventListener('pointerdown', this._manOff, true);
    if (this.surface === 'planner' && !discard) this.persistLocal();
    if (this._ro) this._ro.disconnect();
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    if (this._raf) cancelAnimationFrame(this._raf);
    clearTimeout(this._drawT);
    this.host.innerHTML = '';
  };

  function create(host, opts) {
    if (!host) return null;
    // The 3D mode lives in flux-grapher-3d.js, which only grapher.html loads.
    if (opts && opts.mode === '3d') return window.FluxGrapher3D ? window.FluxGrapher3D.create(host, opts) : null;
    return new Grapher(host, opts || {});
  }

  /** Which half a saved row opens in. The saved-graphs table knows two
      kinds, so a 3D graph is stored as kind 'functions' with kind: '3d' in
      its payload (flux-grapher-3d.js). */
  function kindOf(row) {
    if (row && row.payload && row.payload.kind === '3d') return '3d';
    if (row && row.space === '3d') return '3d';
    return row && row.kind === 'functions' ? 'functions' : 'data';
  }

  /* ══ The planner's Study tools surface ════════════════════════════════
     Both halves behind a switch, the working copy kept locally the way the
     other study tools keep theirs, and the account the planner is already
     signed in to used for saving. */
  function readMode() {
    try { return localStorage.getItem(MODE_KEY) === 'functions' ? 'functions' : 'data'; } catch (e) { return 'data'; }
  }

  /* ── Switching between Functions and Measurements ──────────────────────
     The two tabs used to swap in a single frame: the highlight jumped and the
     new grapher simply replaced the old one. Now the highlight slides to the
     tab you picked and the grapher that opens comes in from that tab's side —
     Functions from the left, Measurements from the right — so the switch reads
     as moving across, not as the page being swapped out. Used by the planner's
     tabs here and by grapher.html's header. Off under reduced motion. */
  /* The tabs in order: the new grapher comes in from the side its tab is
     on, relative to the one you left. */
  const MODE_ORDER = ['functions', 'data', '3d'];
  function reducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  /** Slide the segmented control's highlight under `btn`. */
  function glideSeg(seg, btn, instant) {
    if (!seg || !btn) return;
    let g = seg.querySelector(':scope > .flg-glide');
    if (!g) {
      g = document.createElement('span');
      g.className = 'flg-glide';
      g.setAttribute('aria-hidden', 'true');
      seg.prepend(g);
      seg.classList.add('has-glide');
      instant = true;
      // Labels change width (fonts landing, the short phone labels), so keep
      // the highlight sized to whichever tab is selected.
      if (window.ResizeObserver) {
        new ResizeObserver(() => {
          const on = seg.querySelector('[aria-selected="true"]');
          if (on) glideSeg(seg, on, true);
        }).observe(seg);
      }
    }
    if (!btn.offsetWidth) return;
    if (instant || reducedMotion()) {
      g.style.transition = 'none';
      void g.offsetWidth;
    }
    g.style.width = btn.offsetWidth + 'px';
    g.style.transform = 'translateX(' + btn.offsetLeft + 'px)';
    if (instant || reducedMotion()) {
      void g.offsetWidth;
      g.style.transition = '';
    }
  }
  /** Bring the newly opened grapher in from its tab's side. */
  function enterFrom(root, mode, prevMode) {
    if (!root || !prevMode || prevMode === mode || reducedMotion()) return;
    const cls = 'flg-in-' + (MODE_ORDER.indexOf(mode) < MODE_ORDER.indexOf(prevMode) ? 'l' : 'r');
    root.classList.remove('flg-in-l', 'flg-in-r');
    void root.offsetWidth;
    root.classList.add(cls);
    const done = () => {
      root.classList.remove(cls);
      root.removeEventListener('animationend', onEnd);
    };
    // Only the root's own animation — toasts and pops inside it animate too.
    const onEnd = (e) => { if (e.target === root) done(); };
    root.addEventListener('animationend', onEnd);
    setTimeout(done, 700);
  }

  /* Study tools redraws its panel by throwing the old one away and calling
     mount again: a second tap on the open tab, coming back to the subject.
     Building a new grapher each time read the stored copy, which is up to
     350ms behind the typing, so a reading typed just before a redraw
     vanished, and the next one typed was saved over it. So the grapher that
     is open is kept and moved into the new panel as it is: readings, cursor,
     undo and zoom. LIVE holds one for each `only`, with the box that was
     being typed in. */
  const LIVE = {};
  function noteFocus(e) {
    Object.keys(LIVE).forEach((k) => {
      const v = LIVE[k], inside = v.shell.contains(e.target);
      if (!inside) v.focus = null;
      else if (e.type === 'focusin') v.focus = e.target;
    });
  }

  /** The page is going (closed, reloaded, app switched): save what the last keystroke left waiting. */
  function saveWaiting() {
    Object.keys(LIVE).forEach((k) => {
      const inst = LIVE[k].instance;
      if (inst && inst._saveT && storedText(inst.kind) === inst._stored) inst.persistLocal();
    });
  }

  /** Put the grapher that is already open into `host`. Null if there is none,
      or if the stored copy was changed elsewhere (another tab, signing out). */
  function moveOpen(host, key) {
    const live = LIVE[key], inst = live && live.instance;
    if (!inst) return null;
    if (storedText(inst.kind) !== inst._stored) {
      delete LIVE[key];
      inst.destroy(true);
      return null;
    }
    const box = live.focus;
    // A maths field's own textarea keeps no selection worth restoring: MathQuill holds the cursor.
    const caret = box && box.tagName === 'INPUT' && box.selectionStart != null ? [box.selectionStart, box.selectionEnd, box.selectionDirection] : null;
    host.replaceChildren(live.shell);
    inst.mountMath();
    inst.draw();
    // Taken out of the page, the box lost the keyboard. Give it back, unless
    // the person has moved on to something else.
    const now = document.activeElement;
    if (box && box.isConnected && (!now || now === document.body)) {
      box.focus();
      if (caret) { try { box.setSelectionRange(caret[0], caret[1], caret[2]); } catch (e) { /* not a text box */ } }
    }
    return live;
  }

  /* `only` pins the planner copy to one half: Maths → Grapher is Functions,
     Science → Science toolkit is Measurements. Without it (older callers) both
     halves sit behind the switch as before. */
  function mountPlanner(host, only) {
    only = only === 'functions' || only === 'data' ? only : null;
    const key = only || 'both';
    const open = moveOpen(host, key);
    if (open) return open;
    host.innerHTML = '<div class="flg-shell flg-shell--planner' + (only ? ' flg-shell--' + only : '') + '">'
      + '<div class="flg-pbar">'
      +   (only
        ? '<span class="flg-ptitle">' + (only === 'functions' ? '<b>ƒ(x)</b> Functions' : '<b>±</b> Measurements') + '</span>'
        : '<div class="flg-seg" role="tablist" aria-label="Which grapher">'
          +     '<button type="button" role="tab" data-pmode="functions">Functions</button>'
          +     '<button type="button" role="tab" data-pmode="data">Measurements</button>'
          +   '</div>')
      +   '<span class="flg-grow"></span>'
      +   '<button type="button" class="flg-ibtn" data-pact="save" title="Save to your account" aria-label="Save to your account">' + ICON.cloud + '</button>'
      +   '<button type="button" class="flg-ibtn" data-pact="open" title="Your saved graphs" aria-label="Your saved graphs">' + ICON.folder + '</button>'
      +   '<button type="button" class="flg-ibtn" data-pact="png" title="Download as an image" aria-label="Download as an image">' + ICON.image + '</button>'
      +   '<button type="button" class="flg-ibtn" data-pact="print" title="Print" aria-label="Print the graph">' + ICON.print + '</button>'
      +   '<button type="button" class="flg-ibtn" data-pact="full" title="Open the full-screen grapher" aria-label="Open the full-screen grapher">' + ICON.expand + '</button>'
      + '</div>'
      + '<div class="flg-pbody"></div>'
      + '</div>';
    const body = host.querySelector('.flg-pbody');
    const bar = host.querySelector('.flg-pbar');
    let inst = null;

    function show(mode) {
      const prev = inst ? inst.kind : null;
      if (inst) inst.destroy();
      inst = create(body, { mode: mode, surface: 'planner' });
      bar.querySelectorAll('[data-pmode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.pmode === mode)));
      glideSeg(bar.querySelector('.flg-seg'), bar.querySelector('[data-pmode="' + mode + '"]'), !prev);
      enterFrom(body.firstElementChild, mode, prev);
      if (!only) { try { localStorage.setItem(MODE_KEY, mode); } catch (e) {} }
    }

    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.pmode) { if (!inst || inst.kind !== b.dataset.pmode) show(b.dataset.pmode); return; }
      const act = b.dataset.pact;
      const C = window.FluxGraphCloud;
      if (act === 'png') inst.exportPNG();
      else if (act === 'print') inst.printMenu(b);
      else if (act === 'save') { if (C) C.save(inst); else toast('Saving has not loaded yet.', 'warning'); }
      else if (act === 'open') {
        if (!C) { toast('Saving has not loaded yet.', 'warning'); return; }
        C.open(function (row) {
          /* 3D graphs open in the full-screen grapher, where the 3D mode is;
             the planner's copy of the grapher has only the 2D halves. */
          if (kindOf(row) === '3d') {
            writeJSON(HANDOFF_KEY, { kind: '3d', payload: row.payload, cloud: { id: row.id, title: row.title }, at: Date.now() });
            toast('3D graphs open in the full-screen grapher.', 'info');
            if (window.FluxHub && window.FluxHub.openPage) window.FluxHub.openPage('grapher.html');
            else window.open('grapher.html', '_blank', 'noopener');
            return;
          }
          if (row.kind !== inst.kind) show(row.kind);
          inst.loadDoc(row.payload, { id: row.id, title: row.title });
          toast('Opened "' + row.title + '".', 'success');
        }, only ? { kind: only } : null);
      } else if (act === 'full') {
        inst.persistLocal();
        writeJSON(HANDOFF_KEY, { kind: inst.kind, payload: inst.doc, cloud: inst.cloud, at: Date.now() });
        if (window.FluxHub && window.FluxHub.openPage) window.FluxHub.openPage('grapher.html');
        else window.open('grapher.html', '_blank', 'noopener');
      }
    });

    show(only || readMode());
    if (!Object.keys(LIVE).length) {   // the same listener again is ignored
      document.addEventListener('focusin', noteFocus, true);
      document.addEventListener('pointerdown', noteFocus, true);
      window.addEventListener('pagehide', saveWaiting);
      document.addEventListener('visibilitychange', saveWaiting);
    }
    const live = LIVE[key] = { shell: host.firstElementChild, focus: null, get instance() { return inst; } };
    try {
      if (window.FluxGraphCloud && FluxGraphCloud.onDeleted) {
        FluxGraphCloud.onDeleted((id, title) => { if (inst && LIVE[key] === live) inst.forgetCloud(id, title); });
      }
    } catch (e) {}
    return live;
  }

  /** Study tools → Grapher calls mount(el, { mode: 'simple' }). */
  function mount(host, opts) {
    if (!host) return null;
    const mode = opts && opts.mode;
    if (mode === 'functions' || mode === 'data' || mode === 'full') {
      return create(host, { mode: mode === 'functions' ? 'functions' : 'data', surface: (opts && opts.surface) || 'standalone' });
    }
    return mountPlanner(host, opts && opts.only);
  }

  function mountFunctions(host) { return create(host, { mode: 'functions', surface: 'standalone' }); }

  window.FluxGrapher = {
    create: create,
    mount: mount,
    mountFunctions: mountFunctions,
    glideSeg: glideSeg,
    enterFrom: enterFrom,
    toast: toast,
    ICON: ICON,
    esc: esc,
    openPop: openPop,
    closePop: closePop,
    HANDOFF_KEY: HANDOFF_KEY,
    MODE_KEY: MODE_KEY,
    WORKING_KEY: WORK_KEYS.data,
    PALETTE: PALETTE,
    kindOf: kindOf,
    MODES: MODE_ORDER,
    // Shared with the 3D mode (flux-grapher-3d.js).
    _shared: { typesetExpr: typesetExpr, isFormatted: isFormatted, openMenu: openMenu, reducedMotion: reducedMotion },
    // For the unit tests: pure functions, no DOM.
    _test: {
      keyPoints: keyPoints, intersections: intersections, parseExpr: parseExpr,
      normaliseDoc: normaliseDoc, tablePoints: tablePoints, uncOf: uncOf, fmtTick: fmtTick,
      computeTable: computeTable, parseDomain: parseDomain, manualSpread: manualSpread, docIsBlank: docIsBlank,
      fitManyStarts: fitManyStarts, parseListBody: parseListBody, fittedEquation: fittedEquation,
      implicitSVG: implicitSVG, pastedGrid: pastedGrid,
    },
  };
})();
