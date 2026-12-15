import { test, expect, type Page, type Route } from '@playwright/test';

/*
 * Flux Lingo, Dictionary tab (translate.html#dict). Stands alone — no
 * bundles, no sign-in. Wiktionary is stubbed: tests never reach the network.
 * The stubs are cut down from real Wiktionary answers (December 2026).
 */

const DEFS: Record<string, unknown> = {
  casa: {
    es: [
      { partOfSpeech: 'Noun', definitions: [{ definition: '<a href="/wiki/house">house</a>', parsedExamples: [{ example: 'Mi <b>casa</b> es tu casa.', translation: 'My <b>house</b> is your house.' }] }] },
      { partOfSpeech: 'Verb', definitions: [{ definition: 'inflection of <span class="form-of-definition-link"><i lang="es"><a href="/wiki/casar#Spanish">casar</a></i></span>' }] },
    ],
  },
  'mañana': { es: [{ partOfSpeech: 'Adverb', definitions: [{ definition: 'tomorrow' }] }, { partOfSpeech: 'Noun', definitions: [{ definition: 'morning' }] }] },
  manana: { en: [{ partOfSpeech: 'Adverb', definitions: [{ definition: 'Alternative spelling of mañana' }] }] },
  hablar: { es: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'to speak' }] }] },
};
const WIKITEXT: Record<string, string> = {
  casa: '==Spanish==\n\n===Noun===\n{{es-noun|f|dim=casita}}\n\n# [[house]]\n\n===Verb===\n{{es-verb form of|casar}}\n',
  'mañana': '==Spanish==\n\n===Adverb===\n{{es-adv}}\n\n# tomorrow\n\n===Noun===\n{{es-noun|f}}\n\n# morning\n',
  manana: '{{also|mañana}}\n==English==\n\n===Adverb===\n{{en-adv|-}}\n\n# {{altsp|en|mañana}}.\n',
  hablar: '==Spanish==\n\n===Verb===\n{{es-verb}}\n\n# to speak\n',
  house: '==English==\n\n===Noun===\n{{en-noun}}\n\n# A building.\n\n====Translations====\n{{see translation subpage|Noun}}\n',
  'house/translations': '==English==\n\n===Noun===\n\n====Translations====\n{{trans-top-see|human abode|housing}}\n{{multitrans|data=\n* French: {{tt+|fr|maison|f}}\n* Spanish: {{tt+|es|casa|f}}, {{tt|es|casalicio|m}}\n}}\n{{trans-bottom}}\n{{trans-top|theatre}}\n* Spanish: {{tt+|es|teatro|m}}\n{{trans-bottom}}\n',
};

/** Stubs Wiktionary; returns the Api-User-Agent each request carried. */
async function stubWiktionary(page: Page) {
  const agents: string[] = [];
  await page.route('https://en.wiktionary.org/**', (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'api-user-agent' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    agents.push(req.headers()['api-user-agent'] || '');
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    const def = url.pathname.match(/^\/api\/rest_v1\/page\/definition\/(.+)$/);
    if (def) {
      const w = decodeURIComponent(def[1]);
      return DEFS[w] ? json(DEFS[w]) : json({ title: 'Not found.' }, 404);
    }
    const action = url.searchParams.get('action');
    if (action === 'parse') {
      const w = url.searchParams.get('page') || '';
      return WIKITEXT[w] !== undefined ? json({ parse: { title: w, wikitext: WIKITEXT[w] } }) : json({ error: { code: 'missingtitle' } });
    }
    if (action === 'opensearch') {
      const q = url.searchParams.get('search') || '';
      return json([q, Object.keys(WIKITEXT).filter((k) => k.startsWith(q) && !k.includes('/')), [], []]);
    }
    return json({}, 404);
  });
  return agents;
}

async function openDict(page: Page, hash = '#dict/es') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/translate.html' + hash);
  return errors;
}
async function lookUp(page: Page, word: string) {
  await page.locator('#lgDQ').fill(word);
  await page.locator('#lgDQ').press('Enter');
}

test.describe('Flux Lingo: Dictionary', () => {
  test('a Spanish word shows its meanings, gender and examples, and names Wiktionary', async ({ page }) => {
    const agents = await stubWiktionary(page);
    const errors = await openDict(page);
    await expect(page.locator('.lg-tab[data-tab="dictionary"]')).toHaveAttribute('aria-selected', 'true');
    await lookUp(page, 'casa');
    await expect(page.locator('#lgDOut .lg-inf')).toHaveText('casa');
    await expect(page.locator('#lgDOut .lg-badges')).toContainText('Noun · feminine');
    await expect(page.locator('#lgDOut .lg-defs').first()).toContainText('house');
    await expect(page.locator('#lgDOut .lg-ex-t').first()).toHaveText('My house is your house.');
    await expect(page.locator('#lgDOut [data-look="casar"]')).toBeVisible();
    await expect(page.locator('#lgDOut .lg-foot')).toContainText('Wiktionary');
    await expect(page).toHaveURL(/#dict\/es\/casa$/);
    // Flux names itself to Wikimedia, as their rate-limit rules ask.
    expect(agents.length).toBeGreaterThan(0);
    expect(agents.every((a) => a.startsWith('FluxLingo/'))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('typed without accents, it finds the real word', async ({ page }) => {
    await stubWiktionary(page);
    await openDict(page);
    await lookUp(page, 'manana');
    await expect(page.locator('#lgDOut .lg-inf')).toHaveText('mañana');
    await expect(page.locator('#lgDOut')).toContainText('for “manana”');
    await expect(page.locator('#lgDOut .lg-defs').first()).toContainText('tomorrow');
  });

  test('an English word shows how to say it, with genders, from the translation subpage', async ({ page }) => {
    await stubWiktionary(page);
    await openDict(page);
    await lookUp(page, 'house');
    await expect(page.locator('#lgDOut h2')).toContainText('English “house” in Spanish');
    const first = page.locator('#lgDOut .lg-tr').first();
    await expect(first).toContainText('human abode');
    await expect(first.locator('[data-look="casa"] small')).toHaveText('f');
    await expect(page.locator('#lgDOut .lg-tr')).toHaveCount(2);
    // A translation is one tap from its own entry.
    await first.locator('[data-look="casa"]').click();
    await expect(page.locator('#lgDOut .lg-inf')).toHaveText('casa');
  });

  test('a verb opens in Conjugate', async ({ page }) => {
    await stubWiktionary(page);
    await openDict(page, '#dict/es/hablar');
    await page.locator('#lgDOut [data-conj="hablar"]').click();
    await expect(page.locator('.lg-tab[data-tab="conjugate"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#lgVerb .lg-inf')).toHaveText('hablar');
  });

  test('recent look-ups can be removed one by one or cleared', async ({ page }) => {
    await stubWiktionary(page);
    await openDict(page);
    for (const w of ['casa', 'hablar']) {
      await lookUp(page, w);
      await expect(page.locator('#lgDOut .lg-inf')).toHaveText(w);
    }
    await expect(page.locator('#lgDChips .lg-chip-go')).toHaveText(['hablar', 'casa']);
    await page.getByRole('button', { name: 'Remove hablar from recent' }).click();
    await expect(page.locator('#lgDChips .lg-chip-go')).toHaveText(['casa']);
    await page.reload();
    await expect(page.locator('#lgDChips .lg-chip-go')).toHaveText(['casa']);
    await page.locator('#lgDChips [data-dforget-all]').click();
    await expect(page.locator('#lgDChips .lg-chip-go')).toHaveCount(0);
  });

  test('says so plainly when Wiktionary cannot be reached', async ({ page }) => {
    await page.route('https://en.wiktionary.org/**', (route) => route.abort());
    await openDict(page);
    await lookUp(page, 'casa');
    await expect(page.locator('#lgDOut')).toContainText('The dictionary needs the internet.');
    await expect(page.locator('#lgDOut [data-look="casa"]')).toBeVisible();
  });

  test('the old #translate address opens the Dictionary, and the translator is gone', async ({ page }) => {
    await openDict(page, '#translate');
    await expect(page.locator('.lg-tab[data-tab="dictionary"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.lg-tab[data-tab="translate"]')).toHaveCount(0);
    expect(await page.evaluate(() => typeof (window as any).FluxTranslator)).toBe('undefined');
  });

  test('is listed in Flux Suite', async ({ page }) => {
    await page.goto('/suite.html');
    await expect(page.locator('#apps a.app--translate')).toHaveAttribute('href', 'translate.html');
  });
});
