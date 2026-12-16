import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * The calculator has to give a student the same answer their TI-84 Plus CE
 * gives, digit for digit, or it is worse than useless in a test. These cases
 * were checked against the handheld's documented results: display format
 * (10 digits, ⁻ for negatives, ᴇ for powers of ten, no leading zero), the
 * order of operations it uses, its errors, its statistics and finance, and
 * programs in TI-BASIC.
 */

const sandbox = { window: {}, console, setTimeout, clearTimeout };
vm.createContext(sandbox);
for (const f of ['stats', 'engine', 'editor', 'menus', '', 'graph', 'apps', 'prgm']) {
  const name = f ? 'flux-ti84-' + f + '.js' : 'flux-ti84.js';
  vm.runInContext(readFileSync(new URL('../../public/js/' + name, import.meta.url), 'utf8'), sandbox, { filename: name });
}
const W = sandbox.window;
/** Arrays made inside the sandbox have its prototypes; compare them as plain data. */
const same = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg);
const T = W.FluxTI, S = W.FluxTIStats;

function show(src, st) {
  try {
    const r = T.run(src, st);
    return r.value !== undefined ? T.textOf(r.value, st.mode, { conv: r.conv }) : JSON.stringify(r);
  } catch (e) {
    if (e.ti) return 'ERR:' + e.ti;
    throw e;
  }
}

test('the home screen gives the handheld\'s answers', () => {
  const st = T.freshState();
  const cases = [
    ['2+3*4', '14'], ['⁻2²', '⁻4'], ['2^3^2', '64'], ['1/2π', '1.570796327'], ['2(3)', '6'], ['3→A', '3'], ['2A', '6'],
    ['A²+1', '10'], ['√(2)', '1.414213562'], ['sin(π/6)', '.5'], ['cos(π/2)', '0'], ['sin(π)', '0'],
    ['1/3', '.3333333333'], ['1/3▶Frac', '1/3'], ['.75▶Frac', '3/4'], ['10^(12)', '1ᴇ12'], ['1/8000', '1.25ᴇ⁻4'], ['.00125', '.00125'], ['(1.56ᴇ⁻8)/(.1)^3(.1)^2', '1.56ᴇ⁻7'], ['(1.56ᴇ⁻8)/((.1)^3(.1)^2)', '.00156'], ['9999999999', '9999999999'], ['10^(10)', '1ᴇ10'],
    ['123456789012', '1.23456789ᴇ11'], ['ln(e^(2))', '2'], ['log(1000)', '3'],
    ['5!', '120'], ['.5!', '.8862269255'], ['5 nCr 2', '10'], ['5 nPr 2', '20'], ['{1,2,3}+1', '{2 3 4}'],
    ['{1,2,3}→L₁', '{1 2 3}'], ['sum(L₁)', '6'], ['L₁(2)', '2'], ['L₁²', '{1 4 9}'],
    ['[[1,2][3,4]]→⟦A⟧', '[[1 2][3 4]]'], ['det(⟦A⟧)', '⁻2'], ['⟦A⟧⁻¹', '[[⁻2 1][1.5 ⁻.5]]'],
    ['√(⁻4)', 'ERR:NONREAL ANSWERS'], ['√(⁻4)+0i', '2i'], ['(1+2i)(3-i)', '5+5i'], ['(⁻8)^(1/3)', '⁻2'],
    ['1/0', 'ERR:DIVIDE BY 0'], ['ln(0)', 'ERR:DOMAIN'], ['2+', 'ERR:SYNTAX'], ['(2+3', '5'], ['sin(30', '⁻.9880316241'],
    ['int(⁻2.5)', '⁻3'], ['iPart(⁻2.5)', '⁻2'], ['round(π,3)', '3.142'], ['gcd(12,18)', '6'],
    ['seq(X²,X,1,5)', '{1 4 9 16 25}'], ['Σ(N,N,1,100)', '5050'], ['fnInt(X²,X,0,3)', '9'],
    ['normalcdf(⁻1,1)', '.6826894921'], ['invNorm(.975)', '1.959963985'], ['invNorm(.95,0,1,CENTER)', '{⁻1.959963985 1.959963985}'],
    ['binompdf(10,.5,5)', '.24609375'], ['3>2', '1'], ['2>1 and 3>2', '1'], ['logBASE(8,2)', '3'], ['e^(iπ)', '⁻1'],
    ['rref([[2,1,5][1,⁻1,1]])', '[[1 0 2][0 1 1]]'], ['stdDev({1,2,3,4})', '1.290994449'],
    ['1ᴇ100', 'ERR:OVERFLOW'], ['sub("HELLO",2,3)', 'ELL'], ['4→B:B+1', '5'], ['Ans+1', '6'],
    ['{1,2}+{1,2,3}', 'ERR:DIM MISMATCH'], ['L₁(5)', 'ERR:INVALID DIM'],
  ];
  for (const [src, want] of cases) assert.equal(show(src, st), want, src);
});

test('degree mode, DMS and the display modes', () => {
  const st = T.freshState();
  st.mode.angle = 'deg';
  assert.equal(show('sin(30)', st), '.5');
  assert.equal(show('tan(90)', st), 'ERR:DOMAIN');
  assert.equal(show('30.5▶DMS', st), '30°30′0″');
  st.mode.angle = 'rad';
  st.mode.digits = 2;
  assert.equal(show('π', st), '3.14');
  st.mode.digits = 'float';
  st.mode.notation = 'sci';
  assert.equal(show('1234', st), '1234');
  assert.equal(show('32', st), '32');
  assert.equal(show('0.5', st), '.5');
});

test('rand matches a new TI-84 (seed 0)', () => {
  const st = T.freshState();
  assert.equal(show('rand', st), '.9435974025');
  assert.equal(show('rand', st), '.908318861');
});

test('sequence mode supports recursive u(n), v(n), w(n) values and initial terms', () => {
  const st = T.freshState();
  st.mode.graph = 'seq';
  st.y['u(n)'] = 'u(n-1)+u(n-2)';
  st.sequences.u = { nMin: 0, initial: [0, 1] };
  assert.equal(show('u(10)', st), '55');
  assert.equal(show('{u(0),u(1),u(2),u(3),u(4)}', st), '{0 1 1 2 3}');
  T.run('7→u(0)', st);
  assert.equal(show('u(2)', st), '8');
});

test('sequence WEB and phase axes produce the documented coordinate pairs', () => {
  const st = T.freshState();
  st.mode.graph = 'seq';
  st.win.nMin = 0; st.win.nMax = 3; st.win.PlotStart = 0; st.win.PlotStep = 1;
  st.y['u(n)'] = 'u(n-1)+1';
  st.y['v(n)'] = 'v(n-1)+1';
  st.sequences.u = { nMin: 0, initial: [1] };
  st.sequences.v = { nMin: 0, initial: [10] };
  st.ui = { fmt: { seqAxes: 'time' }, yOn: { 'u(n)': true, 'v(n)': true }, yCol: { 'u(n)': '#00f', 'v(n)': '#f00' }, yStyle: {} };
  const G = W.FluxTIGraph, fns = G.activeFns(st);
  const web = G.sequenceGraphData(st, fns, 'web');
  assert.equal(web.series.length, 2, 'WEB plots each selected sequence');
  same(web.series[0].points, [[1, 2], [2, 3], [3, 4]]);
  same(G.sequenceTraceData(st, fns, 'web', 1), { x: 2, y: 3, labels: ['X', 'Y'] });
  same(G.sequenceWebTrail(st, fns, 0, 2), [[1, 0], [1, 2], [2, 2]]);
  const phase = G.sequenceGraphData(st, fns, 'uv');
  same(phase.series[0].points, [[1, 10], [2, 11], [3, 12], [4, 13]]);
  same(G.sequenceTraceData(st, fns, 'uv', 3), { x: 4, y: 13, labels: ['u(n)', 'v(n)'] });
  st.win.PlotStart = 1; st.win.PlotStep = 2;
  same(G.sequenceGraphData(st, G.activeFns(st), 'web').series[0].points, [[2, 4]]);
  same(G.sequenceGraphData(st, G.activeFns(st), 'uv').series[0].points, [[2, 11], [4, 13]]);
  const c = { st, push(form) { this.form = form; } };
  G.format(c);
  const format = c.form;
  same(format.rows()[0].opts, [['Time', 'time'], ['Web', 'web'], ['uv', 'uv'], ['vw', 'vw'], ['uw', 'uw']]);
  format.rows()[0].set('uv');
  assert.equal(st.ui.fmt.seqAxes, 'uv');
  G.window(c);
  same(c.form.rows().slice(0, 4).map((row) => row.label), ['nMin=', 'nMax=', 'PlotStart=', 'PlotStep=']);
});

test('Evo separates intervals, groups distributions, and keeps stat wizards on', () => {
  const st = T.freshState();
  st.mode.model = 'evo';
  st.ui = { fmt: { thick: true }, wizards: false };
  const Core = W.FluxTI84.core;
  const stat = new Core.MenuApp({ st }, 'STAT');
  assert.ok(stat.tabs.some((tab) => tab.name === 'INTERVALS'));
  assert.equal(stat.tabs.find((tab) => tab.name === 'INTERVALS').items.length, 6);
  const distr = new Core.MenuApp({ st }, 'DISTR');
  same(distr.tabs.map((tab) => tab.name), ['NORMAL', 't', 'χ²', 'F', 'BINOMIAL', 'POISSON', 'GEOMETRIC', 'DRAW']);
  const modeRows = new Core.ModeApp({ st }).rows();
  assert.equal(modeRows.some((row) => row.label === 'STAT WIZARDS:'), false);
  const ce = T.freshState(); ce.ui = { fmt: {}, wizards: true };
  assert.equal(new Core.ModeApp({ st: ce }).rows().some((row) => row.label === 'STAT WIZARDS:'), true);
  const apps = new Core.AppsHomeApp({ st });
  assert.match(apps.render(), /Function Editor/);
  assert.match(apps.render(), /Python, unavailable/);
});

test('Evo exposes 17 zoom presets, fractional trace steps, and quick zoom keys', () => {
  const st = T.freshState();
  st.mode.model = 'evo';
  st.ui = { zoomPrev: null, yOn: {}, yCol: {}, yStyle: {}, plots: [] };
  const Core = W.FluxTI84.core;
  const zoomMenu = new Core.MenuApp({ st }, 'ZOOM');
  const zooms = zoomMenu.tabs[0].items;
  assert.equal(zooms.length, 17);
  assert.equal(zooms[0].l, 'Zoom Box');
  assert.equal(zooms[3].l, 'Zoom Default');
  assert.equal(zooms[11].l, 'Zoom Frac1/2');
  assert.equal(zooms[16].l, 'Zoom Frac1/10');

  const G = W.FluxTIGraph;
  assert.equal(G.applyZoom({ st }, 'ZoomFrac1/2'), true);
  assert.equal((st.win.Xmax - st.win.Xmin) / 319, 0.25);
  assert.equal((st.win.Ymax - st.win.Ymin) / 209, 0.25);
  assert.equal(st.win.TraceStep, 0.5);
  const before = st.win.Xmax - st.win.Xmin;
  const graph = new G.GraphApp({ st });
  assert.equal(graph.key('add'), true);
  assert.ok(st.win.Xmax - st.win.Xmin < before);
  assert.equal(graph.key('sub'), true);
  assert.equal(st.win.Xmax - st.win.Xmin, before);
});

test('distributions and the STAT tests', () => {
  const near = (a, b, tol = 5e-10) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
  near(S.invT(0.975, 10), 2.228138852, 5e-9);
  near(S.chi2cdf(0, 3.841458821, 1), 0.95, 1e-9);
  const z = S.zTest(0, 1, 0.5, 25, 'ne');
  near(z.z, 2.5);
  near(z.p, 0.0124193306, 1e-9);
  near(S.onePropZTest(0.5, 60, 100, 'ne').p, 0.0455002639, 1e-9);
  const chi = S.chi2Test([[10, 20], [30, 40]]);
  near(chi.chi2, 0.7936507937, 1e-9);
  assert.equal(chi.df, 1);
  same(chi.expected.map((r) => r.map((v) => +v.toFixed(9))), [[12, 18], [28, 42]]);
});

test('TVM, polynomial roots and systems', () => {
  const pmt = S.tvmSolve({ N: 360, I: 6, PV: 200000, PMT: 0, FV: 0, PY: 12, CY: 12, begin: false }, 'PMT');
  assert.equal(+pmt.toFixed(6), -1199.10105);
  const i = S.tvmSolve({ N: 360, I: 0, PV: 200000, PMT: -1199.101050, FV: 0, PY: 12, CY: 12, begin: false }, 'I');
  assert.equal(+i.toFixed(6), 6);
  same(S.polyRoots([1, -5, 6]).map((r) => [+r[0].toFixed(9), r[1]]), [[3, 0], [2, 0]]);
  const im = S.polyRoots([1, 0, 1]).map((r) => [r[0], +r[1].toFixed(9)]).sort((a, b) => b[1] - a[1]);
  same(im, [[0, 1], [0, -1]]);
  const sys = S.solveSystem([[1, 1, 3], [1, -1, 1]]);
  assert.equal(sys.kind, 'unique');
  same(sys.x.map((v) => +v.toFixed(9)), [2, 1]);
  assert.equal(S.solveSystem([[1, 1, 3], [2, 2, 7]]).kind, 'none');
  assert.equal(S.solveSystem([[1, 1, 3], [2, 2, 6]]).kind, 'infinite');
});

test('the test forms compute from lists and store their results', () => {
  const st = T.freshState();
  st.ui = { history: [], ynodes: {}, yOn: {}, tests: {} };
  st.lists['L₁'] = [1, 2, 3, 4, 5];
  const c = { st };
  const A = W.FluxTIApps;
  const r = A.TESTS.ttest.run(c, { inpt: 'data', mu0: 2, list: 'L₁', freq: '', alt: 'ne' });
  const t = r.rows.find((x) => x[0] === 't')[1];
  assert.equal(+t.toFixed(9), 1.414213562);
  assert.equal(r.rows.find((x) => x[0] === 'df')[1], 4);
  // Freq:1 is the same as no frequency list.
  const r1 = A.TESTS.ttest.run(c, { inpt: 'data', mu0: 2, list: 'L₁', freq: '1', alt: 'ne' });
  assert.equal(r1.rows.find((x) => x[0] === 't')[1], t);
  st.mats.A = [[10, 20], [30, 40]];
  A.TESTS.chi2.run(c, { obs: 'A', exp: 'B' });
  same(st.mats.B, [[12, 18], [28, 42]]);
});

test('programs: blocks, loops, labels and the screen', async () => {
  const P = W.FluxTIPrgm, E = W.FluxTIEditor;
  const k = P._test.compile(['If A=1:Then', 'Disp 1', 'Else', 'Disp 2', 'End', 'While 0', 'End', 'Lbl Q']);
  assert.equal(k.endOf[1], 5);
  assert.equal(k.elseOf[1], 3);
  assert.equal(k.endOf[6], 7);
  assert.equal(k.labels.Q, 8);
  same(P._test.splitArgs('I,1,10)'), ['I', '1', '10']);
  same(P._test.splitArgs('"A,B",max(1,2),3'), ['"A,B"', 'max(1,2)', '3']);

  const st = T.freshState();
  st.ui = { history: [], prgms: {
    DEMO: ['ClrHome', 'Disp "HI"', 'For(I,1,3)', 'Disp I', 'End', 'If I=4:Then', 'Disp "FOUR"', 'Else', 'Disp "NO"', 'End',
      '0→S', 'While S<10', 'S+3→S', 'End', 'IS>(S,20):Disp "SKIPPED"', 'Goto Z', 'Disp "NOT HERE"', 'Lbl Z', 'S'],
  } };
  const c = {
    st, stack: [{}], host: { isConnected: true }, runner: null, errors: [],
    hooks() { return { getKey: () => 0 }; }, render() {}, save() {},
    push(a) { this.stack.push(a); }, top() { return this.stack[this.stack.length - 1]; }, error(kind) { this.errors.push(kind); },
  };
  P.run(c, 'DEMO', E.nodesFromCode('prgmDEMO'));
  // It runs in 12ms slices; on a busy machine one slice is not the whole program.
  for (let i = 0; i < 100 && c.runner; i++) await new Promise((res) => setTimeout(res, 10));
  same(c.errors, []);
  const h = st.ui.history[st.ui.history.length - 1];
  // Numbers from Disp sit at the right edge; text starts at the left.
  same(h.lines, [{ t: 'HI' }, { t: '1', r: true }, { t: '2', r: true }, { t: '3', r: true }, { t: 'FOUR' }, { t: 'SKIPPED' }]);
  // The last line was an expression, so its value shows instead of Done.
  assert.equal(T.displayText(h.out), '13');
  assert.equal(c.stack.length, 1);
});

test('programs: Input waits for an answer, errors stop with the line', async () => {
  const P = W.FluxTIPrgm;
  const st = T.freshState();
  st.ui = { history: [], prgms: { SQ: ['Input "N=",N', 'Disp N²'], BAD: ['Disp 1', 'Goto X'] } };
  const c = {
    st, stack: [{}], host: { isConnected: true }, runner: null, errors: [],
    hooks() { return { getKey: () => 0 }; }, render() {}, save() {},
    push(a) { this.stack.push(a); }, top() { return this.stack[this.stack.length - 1]; }, error(kind) { this.errors.push(kind); },
  };
  P.run(c, 'SQ');
  const r = c.runner;
  assert.equal(r.state, 'input');
  r.ed.insertTok('7');
  r.submit();
  // The program carries on in timer steps; wait for it to finish rather than
  // for a fixed 30ms, which a busy machine overshoots.
  for (let i = 0; i < 100 && c.runner; i++) await new Promise((res) => setTimeout(res, 10));
  const h = st.ui.history[st.ui.history.length - 1];
  same(h.lines, [{ t: 'N=7' }, { t: '49', r: true }]);
  assert.equal(c.runner, null);

  P.run(c, 'BAD');
  same(c.errors, ['LABEL']);
});


test('tiny but well-scaled linear systems retain their pivots', () => {
  same(S.rref([[1e-13, 0], [0, 1e-13]]), [[1, 0], [0, 1]]);
  same(S.rref([[1e13, 0], [0, 1e13]]), [[1, 0], [0, 1]]);
  same(S.ref([[1e13, 0], [0, 1e13]]), [[1, 0], [0, 1]]);
  same(S.rref([[1, 1e-13]]), [[1, 1e-13]]);
  same(S.ref([[1, 1e-13]]), [[1, 1e-13]]);
  const sys = S.solveSystem([[1e-13, 2e-13]]);
  assert.equal(sys.kind, 'unique');
  assert.equal(sys.x[0], 2);
  assert.equal(S.solveSystem([[0, 1e-13]]).kind, 'none');
  assert.equal(S.solveSystem([[1e13, 1e13], [0, 1e-13]]).kind, 'none');
});

test('matrix inversion is scale-aware and element stores require integer indexes', () => {
  const st = T.freshState();
  T.run('[[.00000000000001]]→⟦A⟧', st);
  const inv = T.run('⟦A⟧⁻¹', st).value;
  same(inv.v, [[1e14]]);

  st.mats.A = [[1, 2], [3, 4]];
  assert.equal(show('9→⟦A⟧(1,1.5)', st), 'ERR:INVALID DIM');
  same(st.mats.A, [[1, 2], [3, 4]]);
  assert.equal(show('9→⟦A⟧(1.5,1)', st), 'ERR:INVALID DIM');
  same(st.mats.A, [[1, 2], [3, 4]]);
});

test('regressions ignore values whose frequency is zero before transforms', () => {
  const fit = S.regress('LnReg', [1, 2, 0], [2, 4, 999], [1, 1, 0]);
  assert.ok(Math.abs(fit.coef.a - 2) < 1e-12);
  assert.ok(Math.abs(fit.coef.b - 2 / Math.log(2)) < 1e-12);
  assert.ok(Number.isFinite(fit.r));
});

test('DBD tolerates numeric dates whose trailing zeroes were stripped', () => {
  assert.equal(S.dbd(1.01, 1.02), 1);
});

test('large random and distribution requests fail before large loops or allocations', () => {
  assert.equal(show('randIntNoRep(1,1000)', T.freshState()), 'ERR:INVALID DIM');
  assert.equal(show('randIntNoRep(1ᴇ16,1ᴇ16)', T.freshState()), 'ERR:DOMAIN');
  assert.equal(show('randBin(1000,.5)', T.freshState()), 'ERR:INVALID DIM');
  assert.equal(show('1ᴇ16 nPr 1ᴇ16', T.freshState()), 'ERR:DOMAIN');
  assert.equal(show('Σ(X,X,1ᴇ16,1ᴇ16)', T.freshState()), 'ERR:DOMAIN');
  assert.throws(() => S.binompdf(999, 0.5), (e) => e.ti === 'INVALID DIM');
  assert.throws(() => S.binomcdf(999, 0.5), (e) => e.ti === 'INVALID DIM');
  assert.throws(() => S.binompdf(1000, 0.5), (e) => e.ti === 'INVALID DIM');
  assert.throws(() => S.binomcdf(1000, 0.5), (e) => e.ti === 'INVALID DIM');
  assert.throws(() => S.invBinom(0.5, 1000, 0.5), (e) => e.ti === 'INVALID DIM');
  assert.throws(() => S.npv(5, 0, [1], [1000]), (e) => e.ti === 'INVALID DIM');
  assert.throws(
    () => S.bal({ PV: 100, PMT: -10, I: 5, PY: 12, CY: 12 }, 1e16, 2),
    (e) => e.ti === 'INVALID DIM'
  );
});

test('TABLE SETUP Depend: Ask accepts and displays manually entered Y values', () => {
  const st = T.freshState();
  st.ui = Object.assign({}, st.ui, { yOn: {}, yCol: {}, yStyle: {} });
  st.y['Y₁'] = 'X+1';
  st.tbl.depend = 'ask';
  const c = { st, rows: () => 8, pop() {}, typeInto: () => false };
  const table = new W.FluxTIGraph.TableApp(c);
  table.col = 1;
  table.ed = { serialize: () => '42', html: () => '42' };
  table.key('enter');
  assert.equal(table.askedY['Y₁'][0], 42);
  assert.match(table.render(), /42/);

  // The placeholder Y₁ column should still be editable when no Y equation is active.
  st.y['Y₁'] = '';
  const blankTable = new W.FluxTIGraph.TableApp(c);
  blankTable.col = 1;
  blankTable.ed = { serialize: () => '17', html: () => '17' };
  blankTable.key('enter');
  assert.equal(blankTable.askedY['Y₁'][0], 17);
  assert.match(blankTable.render(), /17/);
});


test('large integer frequencies do not expand into enormous sample arrays', () => {
  const s = S.oneVar([1, 2], [1e15, 1]);
  assert.equal(s.n, 1e15 + 1);
  assert.equal(s.q1, 1);
  assert.equal(s.med, 1);
  assert.equal(s.q3, 1);
  assert.throws(() => S.oneVar([1], [Infinity]), (e) => e.ti === 'STAT');
  assert.throws(
    () => S.regress('Med-Med', [1, 2, 3], [1, 2, 3], [1e15, 1, 1]),
    (e) => e.ti === 'INVALID DIM'
  );
});


test('graph sampling remains bounded when coordinates stop advancing', () => {
  const ticks = W.FluxTIGraph.tickValues(1e15, 1e15 + 1, 0.1, 301);
  assert.ok(ticks.length > 0 && ticks.length <= 301);
  assert.ok(ticks.every(Number.isFinite));
  assert.ok(ticks.every((v, i) => i === 0 || v > ticks[i - 1]));
  same(W.FluxTIGraph.tickValues(-1, 1, 0.5, 10), [-1, -0.5, 0, 0.5, 1]);
  same(W.FluxTIGraph.steppedValues(1e16, 1e16, 1, 10), [1e16]);
  same(W.FluxTIGraph.steppedValues(1e16, 1e16 + 2, 1, 10), [1e16, 1e16 + 2]);
});

test('fractions: n/d entry, ▶Frac, ▶Dec and the ▶F◀▶D toggle', () => {
  const st = T.freshState();
  const out = (src, fracInput) => { const r = T.run(src, st); return T.textOf(r.value, st.mode, { conv: r.conv, fracInput }); };
  // Typed with the n/d template, AUTO answers come back as a fraction.
  assert.equal(out('1/2+1/3', true), '5/6');
  assert.equal(out('1/2+1/3', false), '.8333333333');
  assert.equal(out('2.375▶Frac'), '19/8');
  assert.equal(out('1/4▶Dec', true), '.25');
  assert.equal(out('7/2▶n/d◀▶Un/d'), '3 1/2');
  // ▶F◀▶D flips whatever would have shown, both ways.
  assert.equal(out('.5▶F◀▶D'), '1/2');
  assert.equal(out('1/2▶F◀▶D', true), '.5');
});

test('every TI-84 Plus CE key and its fraction shortcut are on the keypad', () => {
  const K = W.FluxTI84.core.KEYPAD;
  const ids = [...K.TOP, ...K.MID.flat(), ...K.ROWS.flat()].map((k) => k.id);
  const want = ['yequ', 'window', 'zoom', 'trace', 'graph', '2nd', 'mode', 'del', 'alpha', 'xt', 'stat', 'math', 'apps', 'prgm', 'vars', 'clear',
    'inv', 'sin', 'cos', 'tan', 'pow', 'sq', 'comma', 'lparen', 'rparen', 'div', 'log', '7', '8', '9', 'mul', 'ln', '4', '5', '6', 'sub',
    'sto', '1', '2', '3', 'add', 'on', '0', 'dot', 'neg', 'enter'];
  same(ids.slice().sort(), want.slice().sort());
  // alpha + y= is the FRAC menu (n/d, Un/d, ▶F◀▶D, ▶n/d◀▶Un/d), and its label says so.
  assert.equal(K.ALPHA_TOP.yequ, 'f1');
  assert.match(K.TOP[0].al, /frac/);
  const f1 = new W.FluxTI84.core.MenuApp({ st: T.freshState() }, 'F1');
  same(f1.tabs[0].items.map((i) => i.l), ['n/d', 'Un/d', '▶F◀▶D', '▶n/d◀▶Un/d']);
  const math = new W.FluxTI84.core.MenuApp({ st: T.freshState() }, 'MATH');
  same(math.tabs.map((t) => t.name), ['MATH', 'NUM', 'CMPLX', 'PROB', 'FRAC']);
  same(math.tabs[0].items.slice(0, 2).map((i) => i.l), ['▶Frac', '▶Dec']);
  // On the Evo the fraction template has its own key.
  assert.equal(K.EVO_MID[1][1].main, 'a b/c');
});

test('arrow keys walk the CALC cursor both ways, so Left/Right Bound can be set', () => {
  for (const model of ['ce', 'evo']) {
    for (const zoom of ['ZStandard', 'ZDecimal']) {
      const st = T.freshState();
      st.mode.model = model;
      st.y['Y₁'] = 'X²-4';
      st.ui = { zoomPrev: null, fmt: {}, yOn: { 'Y₁': true }, yCol: { 'Y₁': '#00f' }, yStyle: {}, plots: [] };
      const G = W.FluxTIGraph;
      G.applyZoom({ st }, zoom);
      const errors = [];
      const graph = new G.GraphApp({ st }, { calc: 'zero' });
      graph.c.error = (e) => errors.push(e);
      const start = graph.cx;
      for (let i = 0; i < 40; i++) graph.key('right');
      assert.ok(graph.cx > start + 1, `${model}/${zoom}: right moved ${start} → ${graph.cx}`);
      graph.key('enter');                               // Left Bound
      for (let i = 0; i < 20; i++) graph.key('left');
      const afterLeft = graph.cx;
      for (let i = 0; i < 80; i++) graph.key('left');
      assert.ok(graph.cx < afterLeft - 1, `${model}/${zoom}: left moved ${afterLeft} → ${graph.cx}`);
      // Bounds were entered right-then-left; the zero between is still found.
      graph.key('enter');                               // Right Bound
      graph.key('enter');                               // Guess
      assert.deepEqual(errors, []);
      assert.ok(graph.result && Math.abs(Math.abs(graph.result.x) - 2) < 1e-9, `${model}/${zoom}: zero ${graph.result && graph.result.x}`);
    }
  }
});

test('Intersect accepts a typed guess once both curves are chosen', () => {
  const st = T.freshState();
  st.y['Y₁'] = 'X²-4'; st.y['Y₂'] = 'X+1';
  st.ui = { zoomPrev: null, fmt: {}, yOn: { 'Y₁': true, 'Y₂': true }, yCol: { 'Y₁': '#00f', 'Y₂': '#f00' }, yStyle: {}, plots: [] };
  const G = W.FluxTIGraph;
  G.applyZoom({ st }, 'ZStandard');
  const graph = new G.GraphApp({ st, error(e) { throw new Error(e); } }, { calc: 'isect' });
  graph.key('enter'); graph.key('enter');
  graph.key('neg'); graph.key('2'); graph.key('enter');
  assert.ok(Math.abs(graph.result.x - (1 - Math.sqrt(21)) / 2) < 1e-9, String(graph.result.x));
});
