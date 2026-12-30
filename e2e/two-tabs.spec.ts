import { test, expect, type Page } from '@playwright/test';

/*
 * The same deck or drawing open in two tabs. Each tab saves only what was
 * changed in it, and something deleted in one tab stays deleted.
 */

// Nothing here needs the network.
test.beforeEach(({ context }) => context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort()));

const decks = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('flux_flash_decks_v1') || '{"decks":[]}').decks.filter((d: any) => !d.deleted));
const docs = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('flux_pixel_docs_v1') || '{"docs":[]}').docs);

async function stroke(page: Page, x: number, y: number) {
  const box = (await page.locator('#pxSvg').boundingBox())!;
  await page.locator('[data-tool="pen"]').click();
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + x + i * 12, box.y + y + (i % 2) * 15);
  await page.mouse.up();
}

test.describe('Flashcards in two tabs', () => {
  async function deckUrl(page: Page) {
    await page.goto('/flashcards.html');
    await page.locator('[data-sample="capitals"]').click();
    await expect(page.locator('.ff-deck-head h1')).toBeVisible();
    return page.url();
  }

  test('grading in Learn keeps what the other tab edited, and undo takes back only the grade', async ({ page, context }) => {
    const url = await deckUrl(page);
    await page.goto(url + '/learn');
    await expect(page.locator('.ff-learn-q')).toHaveText('Australia');

    const other = await context.newPage();
    await other.goto(url + '/edit');
    await other.getByLabel('Deck title').fill('Capitals, my way');
    await other.getByLabel('Definition 1', { exact: true }).fill('Canberra (not Sydney)');
    await other.getByLabel('Delete card 3', { exact: true }).click();
    await other.locator('[data-done]').click();
    await expect(other.locator('.ff-deck-head h1')).toHaveText('Capitals, my way');
    const gone = await other.evaluate(() => JSON.parse(localStorage.getItem('flux_flash_decks_v1')!).decks[0].cards.length);

    await page.keyboard.press('Space');
    await page.keyboard.press('3');
    let [deck] = await decks(page);
    expect(deck.title).toBe('Capitals, my way');
    expect(deck.cards).toHaveLength(gone);
    expect(deck.cards[0].def).toBe('Canberra (not Sydney)');
    expect(deck.cards[0].s.state).toBe('learning');

    await page.locator('[data-undo]').click();
    [deck] = await decks(page);
    expect(deck.cards[0].def).toBe('Canberra (not Sydney)');
    expect(deck.cards[0].s).toBeUndefined();
  });

  test('an open editor keeps the grades given in the other tab', async ({ page, context }) => {
    const url = await deckUrl(page);
    await page.goto(url + '/edit');
    const other = await context.newPage();
    await other.goto(url + '/learn');
    await other.keyboard.press('Space');
    await other.keyboard.press('4');
    await page.getByLabel('Definition 2', { exact: true }).fill('Ottawa, Ontario');
    await page.locator('[data-done]').click();
    const [deck] = await decks(page);
    expect(deck.cards[0].s.state).toBe('review');
    expect(deck.cards[1].def).toBe('Ottawa, Ontario');
  });

  test('a deck deleted in one tab is not brought back by studying it in the other', async ({ page, context }) => {
    const url = await deckUrl(page);
    await page.goto(url + '/learn');
    const other = await context.newPage();
    other.on('dialog', (d) => d.accept());
    await other.goto(url);
    await other.locator('[data-act="delete"]').click();
    await expect.poll(() => decks(other)).toEqual([]);
    await page.keyboard.press('Space');
    await page.keyboard.press('3');
    expect(await decks(page)).toEqual([]);
  });

  test('undo on the last card does not add a second copy of it', async ({ page }) => {
    await page.goto('/flashcards.html');
    await page.evaluate(() => { const F = (window as any).FluxFlash; const d = F.newDeck({ title: 'One', cards: [{ term: 'a', def: 'b' }] }); d.id = 'one'; F.putDeck(d); location.hash = '#/deck/one/learn'; });
    await expect(page.locator('.ff-scount')).toHaveText('1 to go');
    await page.keyboard.press('Space');
    await page.keyboard.press('1');
    await page.locator('[data-undo]').click();
    await expect(page.locator('.ff-scount')).toHaveText('1 to go');
  });
});

test.describe('Pixel in two tabs', () => {
  async function twoTabs(page: Page, other: Page) {
    await page.setViewportSize({ width: 1366, height: 860 });
    await other.setViewportSize({ width: 1366, height: 860 });
    await page.goto('/pixel.html');
    await page.locator('[data-new="grid"]').click();
    await expect(page.locator('#pxSvg')).toBeVisible();
    await stroke(page, 100, 200);
    await expect.poll(async () => (await docs(page))[0].items.length).toBe(1);
    await other.goto(page.url());
    await expect(other.locator('#pxSvg')).toBeVisible();
  }

  test('leaving a tab where nothing was drawn keeps the other tab\'s work', async ({ page, context }) => {
    const other = await context.newPage();
    await twoTabs(page, other);
    await stroke(other, 300, 300);
    await expect.poll(async () => (await docs(other))[0].items.length).toBe(2);
    await page.locator('.px-top a[href="#/"]').click();
    await expect(page.locator('.px-card')).toHaveCount(1);
    expect((await docs(page))[0].items).toHaveLength(2);
  });

  test('strokes made in both tabs are all kept, even when a tab closes at once', async ({ page, context }) => {
    const other = await context.newPage();
    await twoTabs(page, other);
    await stroke(other, 300, 300);
    await expect.poll(async () => (await docs(other))[0].items.length).toBe(2);
    await stroke(page, 500, 200);
    await page.reload(); // inside the 350 ms before a save
    expect((await docs(other))[0].items).toHaveLength(3);
    await stroke(other, 300, 450);
    await other.locator('.px-top a[href="#/"]').click();
    // The click changes the address; the drawing is saved when the page hears about that, a moment later.
    await expect.poll(async () => (await docs(other))[0].items.length).toBe(4);
  });

  test('a drawing deleted in one tab does not come back from the other', async ({ page, context }) => {
    const other = await context.newPage();
    other.on('dialog', (d) => d.accept());
    await twoTabs(page, other);
    await other.locator('.px-top a[href="#/"]').click();
    await other.locator('[data-del]').click();
    await expect.poll(() => docs(other)).toEqual([]);
    await page.locator('.px-top a[href="#/"]').click();
    await expect(page.locator('.px-empty')).toBeVisible();
    expect(await docs(page)).toEqual([]);
  });

  test('drawing on after the other tab deleted it says so and does not bring it back', async ({ page, context }) => {
    const other = await context.newPage();
    other.on('dialog', (d) => d.accept());
    await twoTabs(page, other);
    await other.locator('.px-top a[href="#/"]').click();
    await other.locator('[data-del]').click();
    await stroke(page, 500, 200);
    await expect(page.getByText('deleted in another tab')).toBeVisible();
    expect(await docs(page)).toEqual([]);
  });
});

test.describe('JREP mentor', () => {
test.use({ timezoneId: 'America/Detroit' });
test('JREP: returning one grade keeps what is typed for the others, and lateness uses the local day', async ({ page }) => {
  await page.addInitScript(() => {
    const sub = (id: string, student: string, at: string) => ({ id, assignment_id: 'a1', class_id: 'life', student_id: student, link: '', note: 'done', submitted_at: at, grade: null, feedback: '' });
    const subs: any[] = [sub('s1', 'u1', '2027-02-06T01:30:00Z'), sub('s2', 'u2', '2027-02-06T06:30:00Z'), sub('s3', 'left1', '2027-02-04T01:30:00Z'), sub('s4', 'left2', '2027-02-04T01:30:00Z')];
    (window as any).FluxJrepVault = {
      account: async () => ({ id: 'm', name: 'Mia Mentor' }),
      schedule: async () => ({ cycle: null, events: [] }),
      load: async () => JSON.parse(JSON.stringify({
        me: { director: false, mentor: true, editor: false }, classes: [{ id: 'life', name: 'Life', code: 'abc234' }],
        members: [{ class_id: 'life', user_id: 'm', role: 'mentor', name: 'Mia Mentor' }, { class_id: 'life', user_id: 'u1', role: 'student', name: 'Ann A', grade: '7' }, { class_id: 'life', user_id: 'u2', role: 'student', name: 'Bob B', grade: '7' }],
        posts: [], comments: [], assignments: [{ id: 'a1', class_id: 'life', title: 'Plan', details: '', due: '2027-02-05', points: 10, week: 1 }], submissions: subs, cycle: null, events: [],
      })),
      grade: async (id: string, grade: number, feedback: string) => { await new Promise((r) => setTimeout(r, 300)); Object.assign(subs.find((s) => s.id === id), { grade, feedback }); },
    };
  });
  await page.goto('/jrep-portal.html#/class/life/work/a1');
  const ann = page.locator('.rv', { hasText: 'Ann A' }), bob = page.locator('.rv', { hasText: 'Bob B' });
  await expect(ann).not.toContainText('late'); // 8:30 pm on the day it was due
  await expect(bob).toContainText('late');
  await expect(page.locator('.stat')).toContainText(/2\s*Turned in\s*0\s*Not yet/);
  await bob.locator('[name="grade"]').fill('7');
  await ann.locator('[name="grade"]').fill('9');
  await ann.getByRole('button').click();
  await bob.locator('[name="feedback"]').click();
  await page.keyboard.type('half written');
  await page.keyboard.press('ArrowLeft');
  await expect(ann.getByRole('button')).toHaveText('Update grade');
  await expect(bob.locator('[name="grade"]')).toHaveValue('7');
  await expect(bob.locator('[name="feedback"]')).toBeFocused();
  await page.keyboard.type('X');
  await expect(bob.locator('[name="feedback"]')).toHaveValue('half writteXn');
});
});
