/**
 * Second pass: writes a plan that goes inside every pop-up the first pass
 * opened. crawl.mjs only presses what is inside a view, so a dialog's own
 * buttons (Save, Cancel, the chips in the task form) need a job of their own.
 *
 *   node scripts/ui-crawl/plan-modals.mjs <plan-dir> <out.json> <crawl output .jsonl…>
 */
import fs from 'node:fs';
import path from 'node:path';

const [planDir, outFile, ...outputs] = process.argv.slice(2);
const jobs = new Map();
for (const f of fs.readdirSync(planDir).filter((n) => /^plan.*\.json$/.test(n))) {
  for (const j of JSON.parse(fs.readFileSync(path.join(planDir, f), 'utf8'))) jobs.set(j.name, j);
}
const found = new Map();
for (const f of outputs) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    const from = jobs.get(o.job);
    if (!from || from.modal || !o.key) continue;
    for (const sel of o.modal || []) {
      const id = (from.url || from.scenario || 'planner') + ' ' + sel;
      if (sel === '.' || found.has(id)) continue;
      found.set(id, {
        name: `popup/${sel} from ${o.job} :: ${o.text}`, modal: true, scope: sel, url: from.url, scenario: from.scenario,
        max: 150, famCap: from.famCap,
        enter: [...(from.enter || []), { key: o.key, scope: from.scope, exclude: from.exclude, wait: 900 }],
      });
    }
  }
}
fs.writeFileSync(outFile, JSON.stringify([...found.values()]));
console.log(`${found.size} pop-ups → ${outFile}`);
