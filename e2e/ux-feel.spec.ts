import { test, expect, type Page } from '@playwright/test';
import { gotoScenario } from './helpers';

/* The small interaction rules in flux-motion-more.js and its styles: confirm
   pulse, edit unfolding from its row, icon crossfade, rubber band, mask reveal,
   staged focus, target sizes, fewer equal choices, an answer within 400 ms. */

async function seed(page: Page) {
  // A two-core test machine counts as low-end, which turns this motion off.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
  });
  await gotoScenario(page, 'guest');
  await page.evaluate(() => {
    const w = window as any;
    // tasks is a script-level binding, reachable by name but not on window.
    (0, eval)(`tasks=[1,2,3].map(i=>({id:1000+i,name:'Task '+i,date:todayStr(),priority:'med',type:'hw',done:false,subtasks:[]}));save('tasks',tasks);`);
    w.renderTasks();
  });
  await expect(page.locator('#taskList .task-item[data-task-id="1001"]')).toBeVisible();
}
const reduceMotion = (page: Page) => page.evaluate(() => document.documentElement.classList.add('flux-reduce-motion'));

test('ticking a task sends out one ring, and none with motion off', async ({ page }) => {
  await seed(page);
  const rings = () => page.evaluate(() => {
    const chk = document.querySelector('#taskList [data-task-id="1001"] .check') as HTMLElement;
    chk.click();
    return chk.querySelectorAll('.fmm-ring').length;
  });
  expect(await rings()).toBe(1);
  await reduceMotion(page);
  await page.evaluate(() => (window as any).renderTasks());
  const off = await page.evaluate(() => {
    const chk = document.querySelector('#taskList [data-task-id="1002"] .check') as HTMLElement;
    chk.click();
    return chk.querySelectorAll('.fmm-ring').length;
  });
  expect(off).toBe(0);
});

test('Edit starts at its task row, ends in place, and saving pulses the row', async ({ page }) => {
  // From midday the "due in the next 12 hours" card pushes the rows below a
  // 720px screen, and a row that is off screen does not pulse.
  await page.setViewportSize({ width: 1280, height: 1100 });
  await seed(page);
  const start = await page.evaluate(() => {
    const row = document.querySelector('#taskList [data-task-id="1002"]')!.getBoundingClientRect();
    (window as any).openEdit(1002);
    const card = document.querySelector('#editModal .modal-card') as HTMLElement;
    const a = card.getAnimations().find((x) => !(x instanceof CSSAnimation))!;
    a.pause(); a.currentTime = 0;
    const top = card.getBoundingClientRect().top;
    a.play();
    return { row: row.top, top };
  });
  expect(Math.abs(start.row - start.top)).toBeLessThan(2);
  await page.waitForTimeout(600);
  const card = page.locator('#editModal .modal-card');
  expect(await card.evaluate((c) => getComputedStyle(c).clipPath)).toBe('none');
  await page.locator('#editText').fill('Renamed');
  await page.locator('#editModal').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#taskList [data-task-id="1002"] .fmm-ring--row')).toBeAttached();
  await expect(page.locator('#editModal')).toBeHidden();
  await expect(page.locator('#taskList [data-task-id="1002"]')).toContainText('Renamed');
});

test('Edit opens the usual way with motion off', async ({ page }) => {
  await seed(page);
  await reduceMotion(page);
  await page.evaluate(() => (window as any).openEdit(1002));
  await expect(page.locator('#editText')).toBeVisible();
});

test('play and pause crossfade, leaving one icon; the timer page steps back', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => (window as any).nav('timer'));
  const btn = page.locator('#timerBtn');
  await btn.click();
  await expect(btn).toContainText('Pause');
  await expect(btn.locator('svg')).toHaveCount(1);
  const setup = page.locator('#timer .t-setup').nth(1);
  await expect(setup).toHaveCSS('opacity', '0.5');
  await expect(page.locator('#timer .t-stage')).toHaveCSS('opacity', '1');
  await setup.hover();
  await expect(setup).toHaveCSS('opacity', '1');
  await btn.click();
  await expect(page.locator('html')).not.toHaveClass(/flux-focus-live/);
});

test('the icon swap overlaps old and new', async ({ page }) => {
  await seed(page);
  const ghosts = await page.evaluate(async () => {
    (window as any).nav('timer');
    (window as any).toggleTimer();
    await new Promise((r) => setTimeout(r, 0));
    return document.querySelectorAll('#timerBtn .fmm-ghost').length;
  });
  expect(ghosts).toBe(1);
});

test('a drag gives less and less past its limit', async ({ page }) => {
  await seed(page);
  const r = await page.evaluate(() => {
    const f = (window as any).FluxMotionMore.rubber;
    return [f(100, 110, 40), f(140, 110, 40), f(-140, 110, 40), f(2000, 110, 40)];
  });
  expect(r[0]).toBe(100);
  expect(r[1]).toBeGreaterThan(110);
  expect(r[1]).toBeLessThan(140);
  expect(r[2]).toBe(-r[1]);
  expect(r[3]).toBeLessThan(150);
});

test('More options uncovers behind a mask; Mark all done waits for sub-tasks', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => (window as any).openEdit(1001));
  const markAll = page.getByRole('button', { name: 'Mark all done' });
  await expect(markAll).toBeHidden();
  await page.locator('#editSubtasks').fill('Read');
  await expect(markAll).toBeVisible();
  const anim = await page.evaluate(() => {
    const d = document.getElementById('editMoreOptions') as HTMLDetailsElement;
    d.open = true;
    return getComputedStyle(d.querySelector('.nt-more-body')!).animationName;
  });
  expect(anim).toBe('fmmUnmaskDown');
});

test('a slow action marks its button within 400 ms and clears it after', async ({ page }) => {
  await seed(page);
  const r = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
    const b = document.createElement('button');
    b.textContent = 'Send';
    document.body.appendChild(b);
    (window as any).FluxMotionMore.busyWhile(b, wait(500));
    const at0 = b.classList.contains('fmm-busy');
    await wait(380);
    const mid = b.getAttribute('aria-busy');
    await wait(300);
    return { at0, mid, end: b.classList.contains('fmm-busy') };
  });
  expect(r).toEqual({ at0: false, mid: 'true', end: false });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('the check box answers to 44px and Add task is 44px tall', async ({ page }) => {
    await seed(page);
    const chk = page.locator('#taskList [data-task-id="1001"] .check');
    await chk.scrollIntoViewIfNeeded();
    const hits = await chk.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return [[0, -21], [0, 21], [-21, 0], [21, 0]].map(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
    });
    expect(hits).toEqual([true, true, true, true]);
    expect((await page.locator('#dashAddTaskBtn').boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  });
});
