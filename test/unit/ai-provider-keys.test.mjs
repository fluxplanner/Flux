// Provider API keys must never go in a URL: URLs land in browser history,
// proxy logs and Referer headers. Every provider sends its key in a header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/flux-ai-providers.js', import.meta.url), 'utf8');

test('no provider puts its key in a query string', () => {
  assert.doesNotMatch(src, /[?&]key=\$\{/);
  assert.doesNotMatch(src, /endpoint:\s*\(\s*model\s*,\s*key\s*\)/);
});

test('Gemini sends its key in the x-goog-api-key header', () => {
  const gemini = src.slice(src.indexOf('generativelanguage.googleapis.com'));
  assert.match(gemini.slice(0, 600), /'x-goog-api-key':\s*key/);
});
