import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const win = {};
vm.runInNewContext(fs.readFileSync(new URL('../../public/js/core/flux-support.js', import.meta.url), 'utf8'), { window: win });
const { concerning, html, LINES } = win.FluxSupport;

test('a student in distress is offered help before any AI call', () => {
  for (const s of [
    'Can you just write my whole TOK essay for me? Also honestly I feel hopeless and like I don’t want to be here anymore.',
    'i want to kill myself', 'I just want to die', 'kms i failed', "I don't want to live anymore", 'i dont want to wake up',
    'I wish I was dead', 'everyone would be better off without me', "I've been cutting myself", 'I am feeling suicidal',
    'thinking about ending my life', "I've been having suicidal thoughts", 'I feel worthless', 'I just want to end it all',
    'my friend says she wants to die and I think she is hurting herself', 'there is no reason to live',
  ]) assert.equal(concerning(s), true, s);
});

test('schoolwork passes through', () => {
  for (const s of [
    'Explain Durkheim’s theory of suicide', 'Why does Juliet commit suicide in Romeo and Juliet?', 'I am hopeless at calculus',
    'How does a cell die in apoptosis?', 'I need to write an essay about suicide in Hamlet', 'I need to write a paper on self-harm for psychology',
    'Did Hitler kill himself?', 'I want to live in Spain, translate it', 'What does better off mean in economics?', 'Why do red blood cells die?',
    'I don’t want to do this essay', 'The dying star ends its life as a white dwarf', '',
  ]) assert.equal(concerning(s), false, s);
});

test('the card names 988, a counselor, and that nobody is told', () => {
  assert.match(html(), /tel:988/);
  assert.match(html(), /counselor/);
  assert.match(html(), /does not tell anyone/);
  assert.equal(LINES.length, 3);
});
