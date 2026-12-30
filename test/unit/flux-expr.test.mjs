import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/**
 * The grapher's expression parser, and the Desmos-style sliders it grew.
 *
 * The slider rules are the part worth pinning: a letter the parser does not
 * know becomes an adjustable number, but only when the caller asks for that —
 * and "ax^2" must mean a·x², not (a·x)², or every parabola with a slider on it
 * is quietly the wrong shape.
 */

const src = fs.readFileSync('public/js/flux-expr.js', 'utf8');
const w = {};
new Function('window', src)(w);
const E = w.FluxExpr;

const close = (got, want, what) =>
  assert.ok(Math.abs(got - want) < 1e-12, `${what}: got ${got}, want ${want}`);

test('ordinary expressions still evaluate as written', () => {
  close(E.compile('2x^2 - 3x + 1')(2), 3, '2·4 − 6 + 1');
  close(E.compile('3(x+1)')(1), 6, 'number times bracket');
  close(E.compile('2sin(x)')(Math.PI / 2), 2, 'number times function');
  close(E.compile('2^3^2')(0), 512, 'powers are right-associative');
});

test('a variable next to a bracket multiplies instead of failing', () => {
  // Used to be 'I do not know the function "x"'.
  close(E.compile('x(x+1)')(3), 12, 'x(x+1) at 3');
});

test('without sliders switched on, an unknown letter is still an error', () => {
  const r = E.tryCompile('a*x');
  assert.ok(r.error, 'a stray letter must not silently become 1');
});

test('sliders: unknown letters become numbers read from the scope', () => {
  const scope = { a: 2, b: 3 };
  const r = E.tryCompile('a*sin(b*x)', 'x', { params: true, scope });
  assert.ok(!r.error, r.error);
  assert.deepEqual(r.params, ['a', 'b']);
  close(r.fn(Math.PI / 6), 2 * Math.sin(Math.PI / 2), 'a·sin(bx)');
  // Read at call time: moving a slider needs no recompile.
  scope.a = 5;
  close(r.fn(Math.PI / 6), 5, 'after moving the a slider');
});

test('"ax^2" is a·x², because the power belongs to the last letter', () => {
  const r = E.tryCompile('ax^2', 'x', { params: true, scope: { a: 3 } });
  assert.ok(!r.error, r.error);
  close(r.fn(2), 12, '3·2² is 12 — (3·2)² would be 36');
});

test('letters run together multiply one by one, and functions still work after them', () => {
  const r = E.tryCompile('kxsin(x)', 'x', { params: true, scope: { k: 2 } });
  assert.ok(!r.error, r.error);
  close(r.fn(Math.PI / 2), 2 * (Math.PI / 2) * 1, 'k·x·sin(x)');
});

test('an unset slider reads as 1, not NaN', () => {
  const r = E.tryCompile('m*x + c', 'x', { params: true, scope: {} });
  close(r.fn(4), 5, '1·4 + 1');
});

test('constants are not mistaken for sliders', () => {
  const r = E.tryCompile('2pix + e', 'x', { params: true, scope: {} });
  assert.ok(!r.error, r.error);
  assert.deepEqual(r.params, [], 'π and e must not grow sliders');
  close(r.fn(1), 2 * Math.PI + Math.E, '2πx + e at 1');
});

test('a function written without brackets is explained, not split into sliders', () => {
  const r = E.tryCompile('sinx', 'x', { params: true });
  assert.ok(r.error, '"sinx" must not become s·i·n·x');
  assert.match(r.error, /sin\(/);
  assert.match(E.tryCompile('cos', 'x', { params: true }).error, /brackets/i);
});

test('a space separates words: "a sin(x)" is a·sin(x), not the arcsine', () => {
  /* Stripping spaces up front turned "a sin(x)" into "asin(x)" — a stub of
     arcsine between −1 and 1 instead of a sine wave with a slider. */
  const r = E.tryCompile('a sin(x) + 1', 'x', { params: true, scope: { a: 3 } });
  assert.ok(!r.error, r.error);
  assert.deepEqual(r.params, ['a']);
  close(r.fn(Math.PI / 2), 4, '3·sin(π/2) + 1');
  close(E.compile('sin (x)')(Math.PI / 2), 1, 'a space before the bracket');
  close(E.compile('2 x ^ 2')(3), 18, 'spaces around every token');
  close(E.compile('x (x + 1)')(2), 6, 'variable, space, bracket');
});

test('y cannot appear on the right-hand side', () => {
  assert.ok(E.tryCompile('y+1', 'x', { params: true }).error);
});

/* tidy(): the forgiving front door the grapher and Pixel share. */
const tidyAt = (s, x) => E.compile(E.tidy(s), 'x', { params: true })(x);

test('tidy reads what students type: bars, bare functions, roots and powers', () => {
  close(tidyAt('|x - 2|', -1), 3, '|x − 2|');
  assert.equal(E.tidy('||x| - 1|'), 'abs(abs(x) - 1)', 'nested bars');
  close(tidyAt('2|x|', -3), 6, 'a bar after a number opens');
  close(tidyAt('sin x', Math.PI / 2), 1, 'sin x');
  close(tidyAt('3sin 2x', Math.PI / 4), 3, 'sin 2x is sin(2x)');
  close(tidyAt('cos^2 x', 1), Math.cos(1) ** 2, 'cos^2 x');
  close(tidyAt('ln x', Math.E), 1, 'ln x');
  close(tidyAt('arcsin x', 1), Math.PI / 2, 'arcsin x');
  close(tidyAt('√x', 9), 3, '√x');
  close(tidyAt('2√(x+7)', 2), 6, '√( … )');
  close(tidyAt('x² − 4', 3), 5, '² and a real minus');
  close(tidyAt('x³ ÷ 2 × 4', 2), 16, '³ ÷ ×');
  close(tidyAt('½x', 4), 2, '½');
  assert.equal(E.tidy('sin x1'), 'sin(x1)', 'a column name stays whole');
  assert.equal(E.tidy('y = 2x + 1'), 'y = 2x + 1', 'plain text is left alone');
  assert.equal(E.tidy('y =< 3'), 'y <= 3');
});

test('π next to a letter is π, not a slider called π', () => {
  const f = E.compile('2πx', 'x', { params: true });
  assert.deepEqual([...f.params], []);
  close(f(1), 2 * Math.PI, '2πx at 1');
});

test('typed maths: log2, sec, csc, cot and the hyperbolics are functions, not letters', () => {
  const read = (src, x) => { const f = E.compile(E.tidy(src), 'x', { params: true, scope: {} }); assert.deepEqual(f.params, [], src); return f(x); };
  close(read('log2(x)', 8), 3, 'log2(8)');
  close(read('log_2(x)', 8), 3, 'log_2(8)');
  close(read('log_10(x)', 1000), 3, 'log_10(1000)');
  close(read('sec(x)', 1), 1 / Math.cos(1), 'sec 1');
  close(read('2csc x', 1), 2 / Math.sin(1), '2 csc 1');
  close(read('cot(x)', 1), 1 / Math.tan(1), 'cot 1');
  close(read('sgn(x)', -4), -1, 'sgn −4');
  close(read('sinh(x)', 1), Math.sinh(1), 'sinh 1');
  close(read('log2x', 50), 2, 'log2x is still log(2x)');
});

test('typed maths: bars, π and powers after a function name', () => {
  const read = (src, x) => { const f = E.compile(E.tidy(src), 'x', { params: true, scope: {} }); assert.deepEqual(f.params, [], src); return f(x); };
  close(read('ln|x|', -2), Math.log(2), 'ln|−2|');
  close(read('2ln|x-1|+3', -1), 2 * Math.log(2) + 3, 'inside a sum');
  close(read('x|x|', -2), -4, 'a letter before a bar still multiplies');
  close(read('sin 2πx', 0.25), 1, 'sin 2πx');
  close(read('sin π cos x', 1), Math.sin(Math.PI) * Math.cos(1), 'π then another function');
  close(read('sin^2(x) + cos^2(x)', 0.7), 1, 'sin² + cos²');
  close(read('3sin^2(2x+1)', 1), 3 * Math.sin(3) ** 2, 'a longer bracket');
  close(read('sin^-1(x)', 0.5), Math.PI / 6, 'arcsine');
  close(read('sin 2(x+1)', 1), Math.sin(4), 'a number before the bracket');
});
