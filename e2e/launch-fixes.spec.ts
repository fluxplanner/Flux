import { test, expect, type Page } from '@playwright/test';
import { gotoScenario } from './helpers';

/*
 * The student test before the January launch (December 2026). One check per
 * finding a student would notice; the finer rules are in the unit tests.
 */

const nav = (page: Page, id: string) => page.evaluate((i) => (window as any).nav(i), id);

test.describe('Launch fixes', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoScenario(page, 'student-semester');
  });

  test('a journal line about self-harm shows where to get help; an ordinary one does not', async ({ page }) => {
    await nav(page, 'mood');
    const line = page.locator('#journalLine');
    await line.fill('Long day, lots of maths');
    await page.evaluate(() => (window as any).saveJournalLine());
    await expect(page.locator('#moodSupport')).toBeEmpty();
    await line.fill("I don't want to be here anymore");
    await page.evaluate(() => (window as any).saveJournalLine());
    await expect(page.locator('#moodSupport')).toContainText('988');
    await expect(page.locator('#moodSupport')).toContainText('741741');
  });

  test('the five mood faces can be seen on the dark theme', async ({ page }) => {
    await nav(page, 'mood');
    const lum = await page.locator('.mood-btn').first().evaluate((el) => {
      const [r, g, b] = getComputedStyle(el).color.match(/[\d.]+/g)!.map(Number);
      return (r + g + b) / 3;
    });
    expect(lum).toBeGreaterThan(150);
  });

  test('a day with no school carries no A/B label', async ({ page }) => {
    const labels = await page.evaluate(() => {
      const w = window as any;
      w.save('flux_cycle_config', { enabled: true, pattern: ['A', 'B'], anchorDate: '2026-11-23' });
      const before = w.getCycleDayLabel('2026-11-26');
      w.save('flux_events', [{ id: 1, date: '2026-11-26', title: 'No school: Thanksgiving', src: 'iae' }]);
      return { before, after: w.getCycleDayLabel('2026-11-26') };
    });
    expect(labels.before).not.toBe('');
    expect(labels.after).toBe('');
  });

  test('an empty or impossible new task says what is wrong', async ({ page }) => {
    await page.evaluate(() => (window as any).openDashAddTaskModal());
    await page.evaluate(() => (window as any).addTask());
    await expect(page.locator('#dashAddTaskModal .flux-field-error')).toContainText('title');
    await page.locator('#taskName').fill('Lab report');
    await page.locator('#taskDifficulty').evaluate((el: HTMLInputElement) => { el.value = '9'; });
    await page.evaluate(() => (window as any).addTask());
    await expect(page.locator('#dashAddTaskModal')).toContainText('Difficulty goes from 1');
    await expect(page.locator('#dashAddTaskModal')).toBeVisible();
  });

  test('the Report button sits in the sidebar and covers nothing', async ({ page }) => {
    for (const height of [900, 720]) {
      await page.setViewportSize({ width: 1440, height });
      await expect(page.locator('#sidebar > #fluxReportFab')).toBeVisible();
      const hit = await page.locator('#sidebar .nav-item', { hasText: 'Settings' }).evaluate((el) => {
        el.scrollIntoView({ block: 'nearest' });
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + 60, r.top + r.height / 2));
      });
      expect(hit, `Settings is covered at ${height}px`).toBe(true);
    }
  });

  test('task buttons, colour swatches and the slider have names', async ({ page }) => {
    await expect(page.locator('#dashboard .task-action-btn[aria-label^="Edit "]').first()).toBeAttached();
    expect(await page.locator('#dashboard .task-action-btn:not([aria-label])').count()).toBe(0);
    await nav(page, 'settings');
    const names = await page.locator('.swatch').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || ''));
    expect(names.length).toBeGreaterThan(5);
    for (const n of names) expect(n).toMatch(/^[A-Z][a-z]/);
    expect(names.join()).not.toContain('#');
  });

  test('students are not offered staff switches', async ({ page }) => {
    await nav(page, 'settings');
    await expect(page.locator('#settings')).not.toContainText('Site enhancements');
    await expect(page.locator('#settings')).not.toContainText('Enable school & work mode');
  });
});

test('on a phone the closed menu and More sheet are out of reach, and the bar names the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoScenario(page, 'student-semester');
  await expect(page.locator('.mob-drawer')).toHaveCSS('visibility', 'hidden');
  await expect(page.locator('.more-sheet')).toHaveCSS('visibility', 'hidden');
  await nav(page, 'goals');
  await expect(page.locator('.topbar-mob-brand-text')).toHaveText('College Prep');
});

test('Flashcards points at pasted lines it could not split', async ({ page }) => {
  await page.goto('/flashcards.html#/import');
  const paste = page.locator('.ff-paste');
  if (!(await paste.isVisible().catch(() => false))) await page.getByRole('link', { name: /import/i }).or(page.getByRole('button', { name: /import/i })).first().click();
  await paste.fill('perro - dog\njust some words\ncasa - house');
  await expect(page.locator('.ff-warn')).toContainText('1 line could not be split');
  await expect(page.locator('.ff-warn')).toContainText('just some words');
});

test('Lingo says a shared form belongs to both verbs, and has a skip link', async ({ page }) => {
  await page.goto('/translate.html');
  await expect(page.locator('.flux-skip')).toHaveAttribute('href', '#ftHost');
  const box = page.locator('[aria-controls="lgSugg"]');
  await box.fill('fuimos');
  await box.press('Enter');
  await expect(page.locator('.lg-also')).toContainText('ser');
});

test('Grapher flags a reading that is not a number', async ({ page }) => {
  await page.goto('/grapher.html');
  const cell = page.locator('.flg--data [data-cell="0:0"]');
  await cell.fill('abc');
  await expect(cell).toHaveAttribute('aria-invalid', 'true');
  await cell.fill('4.2');
  await expect(cell).not.toHaveAttribute('aria-invalid', 'true');
});
