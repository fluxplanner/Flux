import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * The Study tools' own calculators, run from source through the hub's tool
 * registry. Expected answers are worked by hand or taken from a textbook.
 */
const read = (f) => readFileSync(new URL('../../public/js/' + f, import.meta.url), 'utf8');

/* Just enough of a page for the modules to load, and to click their buttons:
   every element is a stub that remembers its value, its HTML and its handlers. */
const els = {};
const el = (id) => (els[id] ||= {
  id, value: '', innerHTML: '', textContent: '', dataset: {}, style: {}, on: {},
  classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
  addEventListener(type, fn) { this.on[type] = fn; },
  querySelector: (q) => el(q.replace('#', '')), querySelectorAll: () => [], closest: () => null,
});
const document = { getElementById: el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => el('new'), body: el('body'), documentElement: el('html') };
const window = { addEventListener() {}, fetch() {} };
const sandbox = vm.createContext({ window, document, console, setTimeout, clearTimeout, requestAnimationFrame() {}, localStorage: { getItem: () => null, setItem() {} } });
window.document = document; window.localStorage = sandbox.localStorage;
const run = (f) => vm.runInContext(read(f), sandbox, { filename: f });
['flux-working-math.js', 'flux-periodic.js', 'flux-reftool-cs.js', 'flux-study-hub.js'].forEach(run);
const hub = window.fluxStudyHub;
const screens = {}, { register } = hub;
hub.register = (subject, tools) => { tools.forEach((t) => { screens[t.id] = t; }); register(subject, tools); };
['flux-study-physics.js', 'flux-study-math.js', 'flux-study-cs.js', 'flux-study-bio.js', 'flux-study-bio-tools.js', 'flux-study-astro.js'].forEach(run);
const T = hub.tools;
const plain = (x) => JSON.parse(JSON.stringify(x));
const close = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.max(1e-30, Math.abs(b)), `${a} should be ${b}`);

test('a number box is read whole or refused, never cut short', () => {
  const { readBox } = hub.helpers;
  assert.equal(readBox('  '), null);
  assert.equal(readBox('384,400'), 384400);
  assert.equal(readBox('-1,234,567.5'), -1234567.5);
  close(readBox('10^-3'), 0.001);
  close(readBox('1×10⁻³'), 0.001);
  close(readBox('6.02e23'), 6.02e23);
  assert.equal(readBox('1/2'), 0.5);
  for (const bad of ['4.7k', '1 2', '12abc', '1,50', '1,2345', '3.0.1', '2½', 'e', '--']) assert.throws(() => readBox(bad), /not a number/, bad);
});

test('ideal gas law: kPa × L is joules', () => {
  assert.equal(T.gasLaw('P=101.325 V=22.414 n=1').T, '273.166 K');       // 101.325 × 22.414 ÷ 8.314
  assert.equal(parseFloat(T.gasLaw({ V: 22.7, n: 1, T: 273.15 }).P).toFixed(1), '100.0');
  close(parseFloat(T.gasLaw({ P: 100, V: 2, T: 298 }).n), 0.080724);
  assert.throws(() => T.gasLaw({ P: 100, V: 2, T: 0 }), /more than zero/);
});

test('kinematics takes the root that happens after the start', () => {
  const r = T.suvat('u=20 a=-9.8 s=-10');                                 // thrown up from 10 m
  close(r.v, -24.4131); close(r.t, 4.53195);
  const up = T.suvat('u=20 a=-9.8 s=10');                                 // 10 m up, twice
  close(up.t, 0.583766, 1e-3); assert.match(up.also, /3\.49/);
  close(T.suvat('u=20 a=-9.8 s=0').t, 4.08163);
  close(T.suvat('v=0 a=-9.8 s=10').u, 14);
  assert.deepEqual(plain(T.suvat('u=0 a=9.8 t=3')), { u: 0, v: 29.4, a: 9.8, t: 3, s: 44.1 });
});

test('kinematics at a steady speed, and values with no answer', () => {
  assert.equal(T.suvat('u=10 a=0 s=100').t, 10);
  assert.equal(T.suvat('u=10 v=10 a=0 t=5').s, 50);
  assert.throws(() => T.suvat('u=5 a=-10 s=100'), /never gets that far/);
  assert.throws(() => T.suvat('u=10 v=10 a=0'), /give t or s/);
  assert.throws(() => T.suvat('u=0 v=10 a=2 t=99'), /do not fit together.*t comes out as 5/);
  assert.throws(() => T.suvat('u=0 v=10 a=-2'), /negative time/);
  assert.throws(() => T.suvat('u=1 v=2'), /Give 3/);
  assert.equal(T.suvat('u=0.3 a=-0.45 s=0.1').v, 0);                      // 0.09 − 0.09, bar rounding
});

test('Ohm\'s law keeps small currents and refuses an open circuit', () => {
  assert.equal(T.ohmsLaw('V=5 R=47000').I, 0.000106383);
  assert.deepEqual(plain(T.ohmsLaw('V=5 R=10000')), { V: 5, I: 0.0005, R: 10000, P: 0.0025 });
  assert.deepEqual(plain(T.ohmsLaw('V=12 R=4')), { V: 12, I: 3, R: 4, P: 36 });
  assert.throws(() => T.ohmsLaw('V=5 I=0'), /No current/);
  assert.throws(() => T.ohmsLaw('V=12 R=4 I=99'), /do not fit together/);
  assert.throws(() => T.ohmsLaw('V=5 R=4.7k'), /not a number/);
});

test('statistics ignores trailing separators and reports a typo', () => {
  const s = T.statsSummary('10, 20, 30,\n');
  assert.equal(s.n, 3); assert.equal(s.mean, 20);
  assert.throws(() => T.statsSummary(''), /No numbers/);
  assert.throws(() => T.statsSummary('1 2 x 3'), /"x" is not a number/);
});

test('base converter checks every digit and stays exact', () => {
  assert.equal(window.fluxReadWhole('1010 1100', 2), 172n);
  assert.equal(window.fluxReadWhole('0b101', 2), 5n);
  assert.equal(window.fluxReadWhole('1,000', 10), 1000n);
  for (const [v, b] of [['1021', 2], ['779', 8], ['1G', 16], ['3.75', 10], ['', 10], ['0x', 16]]) assert.throws(() => window.fluxReadWhole(v, b), `${v} in base ${b}`);
  assert.deepEqual(plain(T.convertBase('FFFFFFFFFFFFFFFF base16')).dec, '18446744073709551615');
  assert.deepEqual(plain(T.convertBase('-5 base10')), { dec: '-5', bin: '-101', oct: '-5', hex: '-5' });
});

test('electron shells come from the configuration', () => {
  const E = window.fluxPeriodic.ELEMENTS;
  const sh = (s) => plain(hub.helpers.shellFill(E.find((e) => e.s === s).n));
  assert.deepEqual(sh('Ne'), [2, 8]);
  assert.deepEqual(sh('K'), [2, 8, 8, 1]);
  assert.deepEqual(sh('Fe'), [2, 8, 14, 2]);
  assert.deepEqual(sh('Cu'), [2, 8, 18, 1]);
  assert.deepEqual(sh('U'), [2, 8, 18, 32, 21, 9, 2]);
  assert.equal(E.length, 118);
  E.forEach((e) => assert.equal(hub.helpers.shellFill(e.n).reduce((a, b) => a + b, 0), e.n, e.s));
});

test('an acid and a base neutralise whichever is typed first', () => {
  assert.equal(hub.balance('HCl + NaOH = NaCl + H2O').type.k, 'Neutralization');
  assert.equal(hub.balance('NaOH + HCl = NaCl + H2O').type.k, 'Neutralization');
  assert.equal(hub.balance('AgNO3 + NaCl = AgCl + NaNO3').type.k, 'Double replacement');
});

test('a Punnett square needs the same genes from both parents', () => {
  assert.deepEqual(plain(T.punnett('Aa x Aa').phenotypeRatio), { A_: 3, aa: 1 });
  assert.deepEqual(plain(T.punnett('AaBb x BbAa')), plain(T.punnett('AaBb x AaBb')));
  assert.deepEqual(Object.values(plain(T.punnett('AaBb x AaBb').phenotypeRatio)).sort(), [1, 3, 3, 9]);
  for (const x of ['Aa x Bb', 'Aa x AaBb', 'AaBb x Aa']) assert.throws(() => T.punnett(x), /same genes/, x);
  assert.throws(() => T.punnett('AaAa x AaAa'), /once/);
});

test('the quarter moons are lit exactly half, on the correct side', () => {
  screens.moon.render(el('moon'));
  const lit = [...els.moon.innerHTML.matchAll(/<path d="M30 4A26 26 0 0 ([01]) 30 56A([\d.]+) 26 0 0 ([01]) 30 4Z"/g)].map((m) => [m[1], m[2], m[3]].join(' '));
  assert.deepEqual(lit, [
    '1 26.00 0', '1 18.38 0', '1 0.00 0', '1 18.38 1',                   // new, crescent, first quarter, gibbous: right limb
    '0 26.00 0', '0 18.38 0', '0 0.00 0', '0 18.38 1',                   // full, gibbous, last quarter, crescent: left limb
  ]);
});

test('the lysosome is in the animal cell only', () => {
  screens.cell.render(el('cell'));
  assert.match(els.cell.innerHTML, /data-id="lyso"/);
  els.cellSeg.on.click({ target: { closest: () => ({ dataset: { cm: 'plant' } }) } });
  assert.doesNotMatch(els.cell.innerHTML, /data-id="lyso"/);
  els.cellSvg.on.click({ target: { closest: () => ({ dataset: { id: 'chloro' } }) } });
  assert.match(els.cellSvg && els.cell.innerHTML, /<h3[^>]*>Chloroplast/);
  els.cellSeg.on.click({ target: { closest: () => ({ dataset: { cm: 'animal' } }) } });
  assert.match(els.cell.innerHTML, /<h3[^>]*>Nucleus/);                  // no chloroplast left behind
});

test('the bio and astronomy boxes show an error for what they cannot read', () => {
  screens.micro.render(el('micro'));
  const magnify = (I, A) => { el('mgI').value = I; el('mgA').value = A; el('mgM').value = ''; els.mgGo.on.click(); return els.mgOut.innerHTML; };
  assert.match(magnify('1,500', '15'), /×100,000/);
  assert.match(magnify('4.7k', '15'), /not a number/);
  screens.distance.render(el('distance'));
  el('dstIn').value = '384,40x'; els.dstGo.on.click();
  assert.match(els.dstOut.innerHTML, /not a number/);
});
