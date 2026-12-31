import { test, expect, type Page } from '@playwright/test';
import { gotoScenario } from './helpers';

const phone = { width: 390, height: 844 };
// A Monday, midday: see now-engine.spec.ts for why the clock is pinned.
const NOON = new Date(2026, 2, 9, 12, 0, 0);

async function withClasses(page: Page, classes: Record<string, unknown>[]) {
  await page.evaluate((list) => {
    const w = window as any;
    w.classes.length = 0;
    w.classes.push(...list);
    w.save('flux_classes', w.classes);
  }, classes);
}
const openForm = (page: Page) => page.evaluate(() => (window as any).openDashAddTaskModal());
const subject = (page: Page) => page.locator('#taskSubject');

test.describe('New task picks the class you are in', () => {
  const chem = { id: 71, period: 1, name: 'Chemistry', days: '', timeStart: '11:30', timeEnd: '12:15' };
  const art = { id: 72, period: 2, name: 'Art', days: '', timeStart: '13:00', timeEnd: '14:00' };

  test.beforeEach(async ({ page }) => {
    await gotoScenario(page, 'student-semester');
    await page.clock.setFixedTime(NOON);
    await withClasses(page, [chem, art]);
  });

  test('during it and just after, but not later', async ({ page }) => {
    const at = (h: number, m: number) => page.evaluate(([hh, mm]) => (window as any).fluxCurrentClassSubject(new Date(2026, 2, 9, hh, mm)), [h, m]);
    expect(await at(12, 0)).toBe('CLS71');
    expect(await at(12, 20)).toBe('CLS71');
    expect(await at(12, 40)).toBe('');
    expect(await at(13, 0)).toBe('CLS72');
    await openForm(page);
    await expect(subject(page)).toHaveValue('CLS71');
  });

  test('the title still wins, and so does the folder it was opened from', async ({ page }) => {
    await openForm(page);
    await page.locator('#taskName').fill('art sketch');
    await expect(subject(page)).toHaveValue('CLS72');
    await page.evaluate(() => { (window as any).closeDashAddTaskModal(true); (window as any).fluxAddTaskInFolder('CLS72'); });
    await page.waitForTimeout(100);
    await expect(subject(page)).toHaveValue('CLS72');
  });
});

test.describe('Study Tools opens on your subjects', () => {
  const pills = (page: Page) => page.locator('#fshRail .fsh-pill').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.sub));
  const open = async (page: Page, names: string[]) => {
    await gotoScenario(page, 'student-semester');
    await withClasses(page, names.map((name, i) => ({ id: 80 + i, period: i + 1, name, days: '' })));
    await page.evaluate(() => (window as any).nav('toolbox'));
    await expect(page.locator('#fshRoot')).toBeVisible();
  };

  test('matched from class names, with every subject one tap away', async ({ page }) => {
    await open(page, ['AP Computer Science A', 'Language Arts 10', 'IB DP Chemistry HL', 'Gym']);
    await expect(page.locator('#fshMineLabel')).toHaveText('Your subjects');
    await expect(page.locator('#fshGroups')).toBeHidden();
    expect(await pills(page)).toEqual(['chemistry', 'cs', 'english']);
    await page.locator('#fshMineToggle').click();
    await expect(page.locator('#fshGroups .fsh-group')).toHaveCount(6);
    await page.locator('#fshMineToggle').click();
    await expect(page.locator('#fshGroups')).toBeHidden();
  });

  test('a subject opened another way joins the row', async ({ page }) => {
    await open(page, ['Algebra II']);
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('music'));
    await expect(page.locator('#fshRail .fsh-pill.active')).toHaveAttribute('data-sub', 'music');
    await expect(page.locator('#fshGroups')).toBeHidden();
  });

  test('no class matches: the full layout', async ({ page }) => {
    await open(page, ['Gym']);
    await expect(page.locator('#fshMine')).toBeHidden();
    await expect(page.locator('#fshGroups')).toBeVisible();
  });
});

test('Home: the three task buttons share a row on a phone', async ({ page }) => {
  await page.setViewportSize(phone);
  await gotoScenario(page, 'student-semester');
  const tops = await page.locator('#dashAddTaskBtn, #dashPlanWeekBtn, #dashFoldersBtn').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const [x, title] = await Promise.all(['#dashAddTaskBtn', '#dashboard .dash-v2-work-title'].map((q) => page.locator(q).evaluate((e) => Math.round(e.getBoundingClientRect().left))));
  expect(x).toBe(title);
});

test('Setup names its steps and marks the current one', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoScenario(page, 'student-semester');
  await page.evaluate(() => (window as any).showOnboarding(3));
  await expect(page.locator('#obProgress .ob-node')).toHaveCount(6);
  await expect(page.locator('#obProgress [aria-current="step"]')).toContainText('School');
  await expect(page.locator('#obProgress .ob-node.done')).toHaveCount(2);
  // A step taller than the screen used to lose its top, with no way to scroll to it.
  expect(await page.locator('#obProgress').evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('Suite: the next app shows at the bottom of a phone screen', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/suite.html');
  const top = await page.locator('.apps-grid .app').nth(1).evaluate((e) => e.getBoundingClientRect().top);
  expect(phone.height - top).toBeGreaterThan(40);
});
