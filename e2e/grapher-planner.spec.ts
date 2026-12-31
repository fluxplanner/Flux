import { test, expect } from '@playwright/test';
import { gotoScenario, showAllSubjects } from './helpers';

/**
 * The grapher inside the planner. Its two halves live in two places now:
 * Maths → Grapher is the Functions grapher, and Science → Lab graphs is the
 * Measurements grapher, each without the switch between them.
 *
 * Same engine as grapher.html, but it lives among 150-odd planner stylesheets,
 * one of which forces padding, margins and font size onto every text field
 * with !important. That turned each table cell into a 40px form box. These
 * pin the cells at spreadsheet size, and that the planner's copy keeps its
 * working state the way the other study tools do.
 */

async function openStudy(page: import('@playwright/test').Page, subject: 'math' | 'labgraph') {
  await page.setViewportSize({ width: 1440, height: 950 });
  await gotoScenario(page, 'student-semester');
  await page.evaluate(() => (window as any).nav('toolbox'));
  await showAllSubjects(page);
  await page.waitForTimeout(600);
  await page.evaluate((s) => (window as any).fluxStudyHub.selectSubject(s), subject);
  await page.locator(`#fshChemTabs [data-tool="${subject === 'math' ? 'graph' : 'lab'}"]`).click();
  await expect(page.locator('.flg-shell--planner')).toBeVisible();
}

test.describe('Grapher in the planner', () => {
  test('Maths holds the Functions grapher and Lab graphs the Measurements one, with no switch', async ({ page }) => {
    await openStudy(page, 'math');
    await expect(page.locator('.flg-shell--planner [data-pmode]')).toHaveCount(0);
    await expect(page.locator('.flg-ptitle')).toContainText('Functions');
    await expect(page.locator('.flg--planner.flg--functions .flg-expr').first()).toBeVisible();
    // Drawn on the next frame, so poll rather than count once.
    await expect.poll(() => page.locator('.flg--planner .flg-plot polyline').count()).toBeGreaterThan(0);

    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('labgraph'));
    await page.locator('#fshChemTabs [data-tool="lab"]').click();
    await expect(page.locator('.flg-ptitle')).toContainText('Measurements');
    await expect(page.locator('.flg--planner.flg--data .flg-table')).toBeVisible();
    const h = await page.locator('.flg-cell').first().evaluate((el) => (el as HTMLElement).offsetHeight);
    expect(h, `a cell is ${h}px tall — the planner's !important input rule is winning`).toBeLessThan(36);
  });

  test('Science toolkit is a science subject: the grapher and the unit converter, together', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await gotoScenario(page, 'student-semester');
    await page.evaluate(() => (window as any).nav('toolbox'));
    await showAllSubjects(page);
    await page.locator('#fshGroups .fsh-group[data-group="science"]').click();
    await expect(page.locator('#fshRail .fsh-pill[data-sub="labgraph"]')).toContainText('Science toolkit');
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('labgraph'));
    await expect(page.locator('#fshChemTabs [data-tool="lab"]')).toBeVisible();
    await expect(page.locator('#fshChemTabs [data-tool="lg-unit-conv"]')).toBeVisible();
    // It left Chemistry, where it sat alone in a "More" unit.
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('chemistry'));
    await expect(page.locator('#fshUnits [data-unit="more"]')).toHaveCount(0);
  });

  test('the grapher\'s own buttons are not painted like planner buttons', async ({ page }) => {
    await openStudy(page, 'labgraph');
    const bg = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundImage);
    /* Polled: the tool can be redrawn just after it appears, and a button
       read in that instant is detached, whose computed style is "" — which
       failed this under load without anything being painted wrong. */
    await expect.poll(() => bg('.flg--planner [data-hist="undo"]'), { message: 'undo is a plain icon button' }).toBe('none');
    await expect.poll(() => bg('.flg--planner [data-tool="in"]'), { message: 'zoom is a plain icon button' }).not.toMatch(/gradient|^$/);
  });

  test('the planner keeps its working graph, like every other study tool', async ({ page }) => {
    await openStudy(page, 'labgraph');
    const t = page.locator('.flg--planner .flg-item--table').first();
    await t.locator('[data-cell="0:0"]').fill('4');
    await t.locator('[data-cell="0:1"]').fill('9');
    await page.waitForTimeout(700);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('flux_lab_graph') || 'null'));
    expect(stored?.items?.[0]?.rows?.[0]?.slice(0, 2)).toEqual(['4', '9']);

    // Leave and come back: the reading is still there.
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('math'));
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('labgraph'));
    await page.locator('#fshChemTabs [data-tool="lab"]').click();
    await expect(page.locator('.flg--planner [data-cell="0:1"]').first()).toHaveValue('9');
  });

  test('a reading typed just before the page is reloaded is kept', async ({ page }) => {
    await openStudy(page, 'labgraph');
    const cell = page.locator('.flg--planner [data-cell="0:0"]').first();
    await expect(cell).toBeVisible();
    await page.evaluate(() => {
      const box = document.querySelector('.flg--planner [data-cell="0:0"]') as HTMLInputElement;
      box.value = '6.5';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      window.dispatchEvent(new Event('pagehide')); // well inside the 350ms
    });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('flux_lab_graph') || 'null')?.items?.[0]?.rows?.[0]?.[0])).toBe('6.5');
  });

  /* Study tools throws the panel away and mounts the grapher again (a second
     tap on the open tab). What was typed in the 350ms before used to go with
     it, and the next reading was saved over it. */
  test('typing and the cursor survive the panel being redrawn, in a table and in an equation', async ({ page }) => {
    await openStudy(page, 'labgraph');
    await page.waitForTimeout(300);
    const cell = page.locator('.flg--planner [data-cell="0:0"]').first();
    /* Same task as the click, so the redraw always lands after the typing and
       before the save. */
    const typeThenRedraw = (tool: string, sel: string, text: string) => page.evaluate(async ([tool, sel, text]) => {
      const shell = document.querySelector('.flg-shell--planner')!.parentElement;
      (document.querySelector(`#fshChemTabs [data-tool="${tool}"]`) as HTMLElement).click();
      const box = document.querySelector('.flg--planner ' + sel) as HTMLInputElement;
      box.focus();
      box.value = text;
      box.setSelectionRange(2, 2);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((done) => { const t = setInterval(() => { if (!shell!.isConnected) { clearInterval(t); done(null); } }, 5); });
    }, [tool, sel, text]);

    await typeThenRedraw('lab', '[data-cell="0:0"]', '4.25');
    await expect(cell).toHaveValue('4.25');
    await expect(cell).toBeFocused();
    // Carries on where the cursor was: 4.|25 → 4.725.
    await page.keyboard.type('7');
    await expect(cell).toHaveValue('4.725');
    await typeThenRedraw('lab', '[data-tname]', 'Pendulum');
    await page.keyboard.type('X');
    await expect(page.locator('.flg--planner [data-tname]').first()).toHaveValue('PeXndulum');
    await expect.poll(() => page.evaluate(() => {
      const t = JSON.parse(localStorage.getItem('flux_lab_graph') || 'null')?.items?.[0];
      return [t?.name, t?.rows?.[0]?.[0]];
    })).toEqual(['PeXndulum', '4.725']);

    // An equation, typed in its maths field.
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('math'));
    await page.locator('#fshChemTabs [data-tool="graph"]').click();
    const row = page.locator('.flg--planner .flg-item--expr').first();
    await expect(row).toHaveClass(/has-mq/);
    await page.waitForTimeout(300);
    await row.locator('.flg-mq').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('y=3x+1');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.evaluate(() => {
      const box = document.activeElement as HTMLElement;
      (document.querySelector('#fshChemTabs [data-tool="graph"]') as HTMLElement).click();
      box.focus();
    });
    await page.waitForTimeout(200);
    await page.keyboard.type('^2');
    await expect(row.locator('.flg-expr')).toHaveValue('y=3x^2+1');

    // The stored copy cleared elsewhere (signing out): the old readings do not come back.
    await page.evaluate(() => { localStorage.removeItem('flux_lab_graph'); localStorage.removeItem('flux_lab_graph_cloud'); });
    await page.evaluate(() => (window as any).fluxStudyHub.selectSubject('labgraph'));
    await expect(cell).toHaveValue('');
  });
});
