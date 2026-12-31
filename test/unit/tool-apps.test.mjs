import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * The standalone tool pages (formulae, data, lab, balance, score, timetable,
 * units): the calculations behind them. Each case here once gave a wrong
 * answer with nothing on the page to say so.
 *
 * The page scripts draw as they load, so they run against a stand-in document
 * whose elements accept anything; only the functions they export are tested.
 */
const read = (f) => readFileSync(new URL('../../public/js/' + f, import.meta.url), 'utf8');

function page(...files) {
  const elements = new Map();
  const make = () => new Proxy(function () {}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'value' || k === 'innerHTML' || k === 'textContent') return '';
      if (k === 'querySelectorAll') return () => [];
      if (k === 'getAttribute') return () => '';
      if (k === Symbol.toPrimitive) return () => '';
      return make();
    },
    set(t, k, v) { t[k] = v; return true; },
    apply() { return make(); },
  });
  const document = {
    querySelector(s) { if (!elements.has(s)) elements.set(s, make()); return elements.get(s); },
    querySelectorAll: () => [], getElementById: () => make(), addEventListener() {}, body: null,
  };
  const localStorage = { getItem: () => null, setItem() {} };
  const w = {};
  for (const f of files) {
    new Function('window', 'document', 'localStorage', 'Event', 'CustomEvent', read(f))(w, document, localStorage, class {}, class {});
    if (f === 'flux-tool-kit.js') w.FluxTool.tabs = () => {};   // there are no tabs to open
  }
  return w;
}
const near = (got, want, what) => assert.ok(Math.abs(got - want) <= 1e-9 * Math.abs(want), `${what}: got ${got}, want ${want}`);

const kit = page('flux-tool-kit.js', 'flux-formula-data.js');
const T = kit.FluxTool;

/** Solve an equation the way the working pad does. */
function solve(eq, known, x) {
  const [L, R] = eq.split('=').map((s) => T.compile(s));
  const at = (t) => { const s = { ...known, [x]: t }; return [L.fn(s), R.fn(s)]; };
  return T.solve((t) => { const v = at(t); return v[0] - v[1]; }, 1, (t) => Math.max(...at(t).map(Math.abs)));
}

test('the working pad solves for something under a line', () => {
  near(solve('f = 1/T', { f: 50 }, 'T'), 0.02, 'period');
  near(solve('R = V/I', { R: 100, V: 5 }, 'I'), 0.05, 'current');
  near(solve('E = k*q/r^2', { E: 1000, k: 8.99e9, q: 1e-9 }, 'r'), Math.sqrt(8.99e-3), 'distance');
  near(solve('1/f = 1/u + 1/v', { f: 10, u: 30 }, 'v'), 15, 'image distance');
});

test('the working pad solves with very small and very large numbers', () => {
  near(solve('E = h*f', { E: 3.3e-19, h: 6.63e-34 }, 'f'), 3.3e-19 / 6.63e-34, 'frequency');
  near(solve('E = h*f', { h: 6.63e-34, f: 5e14 }, 'E'), 3.315e-19, 'photon energy');
  near(solve('F = q*E', { q: 1.602e-19, E: 1000 }, 'F'), 1.602e-16, 'force on an electron');
  near(solve('F = G*m_1*m_2/r^2', { G: 6.674e-11, m_1: 5, m_2: 8, F: 1e-9 }, 'r'), Math.sqrt(6.674e-11 * 40 / 1e-9), 'separation');
});

test('the working pad picks the positive root, then zero, then a negative one', () => {
  near(solve('v^2 = u^2 + 2*a*s', { u: 0, a: 9.8, s: 10 }, 'v'), 14, 'speed');
  near(solve('s = u*t + (1/2)*a*t^2', { s: 0, u: 10, a: -9.8 }, 't'), 20 / 9.8, 'time back to the ground');
  assert.equal(solve('v = u + a*t', { v: 5, u: 5, a: 2 }, 't'), 0);
  assert.equal(solve('p^2 + 2*p*q + q^2 = 1', { q: 1 }, 'p'), 0);
  near(solve('v = u + a*t', { v: 2, u: 10, a: 4 }, 't'), -2, 'negative time');
});

test('the working pad says when there is no answer', () => {
  assert.ok(Number.isNaN(solve('x + 5 = x + 3', {}, 'x')));
  assert.ok(Number.isNaN(solve('y = 1/x', { y: 0 }, 'x')));
  assert.ok(Number.isNaN(solve('x^2 = 0 - 4', {}, 'x')));
});

test('every formula offered to the pad is one equation the pad can read', () => {
  const items = Object.values(kit.FLUX_FORMULA_DATA).flat().flatMap((g) => g.items);
  const pads = items.filter((i) => i.pad);
  assert.ok(pads.length > 40);
  for (const i of pads) {
    const sides = i.pad.split('=');
    assert.equal(sides.length, 2, i.pad);
    sides.forEach((s) => T.compile(s));
  }
  const pad = (f) => items.find((i) => i.f === f).pad;
  assert.equal(pad('F = ma'), 'F = m*a');
  // 4π² over GM, not over G and then times M: Earth, 6700 km out.
  near(solve(pad('T² = (4π²/GM) · r³'), { G: 6.674e-11, M: 5.97e24, r: 6.7e6 }, 'T'), 2 * Math.PI * Math.sqrt(6.7e6 ** 3 / (6.674e-11 * 5.97e24)), 'orbit');
  near(solve(pad('F = Δp / Δt'), { dp: 12, dt: 4 }, 'F'), 3, 'impulse');
  near(solve(pad('v² = u² + 2as'), { u: 3, v: 5, a: 2 }, 's'), 4, 'distance');
  near(solve(pad('Q = mcΔT'), { m: 2, c: 4186, dT: 10 }, 'Q'), 83720, 'heat');
});

const D = page('flux-tool-kit.js', 'flux-app-data.js').fluxData;

test('data: a blank first cell stays in its column', () => {
  const t = D.parse('A\tB\tC\n1\t10\t100\n\t20\t200\n3\t30\t300');
  assert.deepEqual(t.head, ['A', 'B', 'C']);
  assert.deepEqual(t.cols, [[1, NaN, 3], [10, 20, 30], [100, 200, 300]]);
  assert.equal(D.stats(t.cols[0]).mean, 2);
});

test('data: thousands commas are read, and text that is not a number is counted', () => {
  assert.deepEqual(D.parse('City\tPeople\nA\t1,200\nB\t2,400\nC\t900').cols[1], [1200, 2400, 900]);
  assert.equal(D.parse('x\ty\n1\t5\n2\tn/a').skipped, 1);
  assert.equal(D.parse('Name\ty\nAnn\t5\nBen\t6').skipped, 0);
});

test('data: a blank cell in the first row does not make it a heading', () => {
  const t = D.parse('1,,3\n4,5,6\n7,8,9');
  assert.deepEqual(t.head, ['Column 1', 'Column 2', 'Column 3']);
  assert.deepEqual(t.cols, [[1, 4, 7], [NaN, 5, 8], [3, 6, 9]]);
  assert.deepEqual(D.parse('\t1\t2\n\t3\t4'), { head: ['Column 1', 'Column 2'], cols: [[1, 3], [2, 4]], skipped: 0 });
});

test('data: a flat line has no correlation coefficient', () => {
  for (const y of [5, 0.1]) {
    const r = D.regress([1, 2, 3], [y, y, y]);
    assert.ok(Number.isNaN(r.r) && Number.isNaN(r.r2));
    assert.deepEqual([r.m, r.c], [0, y]);
  }
  near(D.regress([1, 2, 3], [2, 9, 4]).r2, 1 / 13, 'R² of a poor fit');
  assert.ok(D.regress([0.1, 0.1, 0.1], [1, 2, 3]).err);
});

test('lab: an uncertainty can be a percentage or use a decimal comma', () => {
  const { amount } = page('flux-tool-kit.js', 'flux-app-lab.js').fluxLab;
  near(amount('5%', 12), 0.6, '5% of 12');
  near(amount('5 %', -12), 0.6, '5% of −12');
  near(amount('0,6', 12), 0.6, 'decimal comma');
  near(amount('± 0.6', 12), 0.6, 'with the sign');
  assert.equal(amount('', 12), 0);
  for (const bad of ['about 1', '1,000', '%', '0.6V']) assert.ok(Number.isNaN(amount(bad, 12)), bad);
});

test('balance: masses are read whole or not at all', () => {
  const B = page('flux-tool-kit.js', 'flux-periodic.js', 'flux-chem.js', 'flux-app-balance.js').fluxBalance;
  assert.equal(B.mass('1,400'), 1400);
  assert.equal(B.mass('28 g'), 28);
  assert.equal(B.mass('180.16 g/mol'), 180.16);
  for (const bad of ['', '1,4', '12 kg', '3 4']) assert.ok(Number.isNaN(B.mass(bad)), bad);
  assert.deepEqual(B.percents('C 40.0 g\nH: 6.7%\n\nO 53.3'), [{ s: 'C', v: 40 }, { s: 'H', v: 6.7 }, { s: 'O', v: 53.3 }]);
  assert.throws(() => B.percents('C 40.0\nhydrogen 6.7\nO 53.3'), /hydrogen 6\.7/);
});

test('score: D- counts, and percentages keep their bands', () => {
  const { points } = page('flux-tool-kit.js', 'flux-app-score.js').fluxScore;
  assert.equal(points('d-', 'reg', 'u4'), 0.7);
  assert.equal(points('66', 'reg', 'u4'), 1);
  assert.equal(points('64', 'reg', 'u4'), 0);
  assert.equal(points('95', 'ap', 'w5'), 5);
});

test('timetable: days off that are not dates are reported, not ignored', () => {
  const { offDays, timed } = page('flux-tool-kit.js', 'flux-app-timetable.js').fluxTimetable;
  const r = offDays('2026-12-24 to 2026-12-26\n25/12/2026\n2026-02-31\n2027-01-04');
  assert.deepEqual(Object.keys(r.set), ['2026-12-24', '2026-12-25', '2026-12-26', '2027-01-04']);
  assert.deepEqual(r.bad, ['25/12/2026', '2026-02-31']);
  assert.equal(timed({ start: '08:00', end: '08:50' }), true);
  assert.equal(timed({ start: '08:00', end: '' }), false);
});

test('units: exact factors give whole answers', () => {
  const U = page('flux-reftool-units.js').FluxUnitConverter;
  near(U.convert('speed', 36, 'km/h', 'm/s'), 10, 'km/h');
  near(U.convert('volume', 1, 'gal', 'cup'), 16, 'cups in a gallon');
  near(U.convert('mass', 1, 'ton', 'lb'), 2000, 'pounds in a ton');
  near(U.convert('area', 1, 'mi²', 'acre'), 640, 'acres in a square mile');
  assert.equal(U.convert('temperature', 0, 'K', 'K'), 0);
  assert.equal(U.convert('temperature', -459.67, 'F', 'K'), 0);
  assert.equal(U.fmt(0), '0');
});
