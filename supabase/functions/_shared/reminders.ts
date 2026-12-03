/**
 * Due-soon reminders and the calendar feed: the parts that only look at a
 * student's planner blob (user_data.data: tasks, settings, sessionLog).
 *
 * Pure functions: no network, no Deno APIs, so test/unit/reminders.test.mjs
 * runs them under Node. notify-push, chat-bot and ical-feed do the fetching
 * and sending and call these.
 */

export type Task = {
  id?: unknown;
  name?: unknown;
  date?: unknown;
  done?: unknown;
  subject?: unknown;
};

/** "YYYY-MM-DD" for the given instant as seen in a time zone. */
export function localDate(tz: string, at: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** "HH:MM" (24-hour) for the given instant as seen in a time zone. */
export function localHM(tz: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(at);
}

/** The calendar day after a "YYYY-MM-DD" date. */
export function nextDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** True when "HH:MM" falls in a start–end window that may wrap midnight. */
export function inWindow(hm: string, start: string, end: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return false;
  return start <= end ? hm >= start && hm <= end : hm >= start || hm <= end;
}

export function openTasks(blob: unknown): Task[] {
  const tasks = (blob as { tasks?: unknown })?.tasks;
  return (Array.isArray(tasks) ? tasks : []).filter(
    (t): t is Task => !!t && typeof t === "object" && !(t as Task).done,
  );
}

/** Open tasks dated from `from` through `to` (inclusive), soonest first. */
export function tasksBetween(blob: unknown, from: string, to: string): Task[] {
  return openTasks(blob)
    .filter((t) => typeof t.date === "string" && t.date >= from && t.date <= to)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/**
 * The once-a-day check: a reminder goes out only when there is work due today
 * or tomorrow, the student has not switched due-soon alerts off, and it is not
 * inside their quiet hours.
 */
export function dueSoonFor(blob: unknown, today: string, nowHM: string): Task[] {
  if (!remindersAllowed(blob, nowHM)) return [];
  return tasksBetween(blob, today, nextDay(today));
}

/** False when the student switched due-soon alerts off or is in quiet hours. */
export function remindersAllowed(blob: unknown, nowHM: string): boolean {
  const b = (blob ?? {}) as Record<string, any>;
  const settings = b.settings ?? b.flux_settings ?? {};
  if (settings.notifyDueSoon === false) return false;
  return !(settings.quiet && inWindow(nowHM, String(settings.dndStart || ""), String(settings.dndEnd || "")));
}

/* ── Canvas ──
   Importing Canvas work into the planner is a button the student presses, so
   the planner misses anything a teacher posted since. The reminder asks Canvas
   itself (planner/items, with the key the student saved to their account) and
   folds the answer in. It only changes the message, never the planner: a
   server write to the task list would race the student's own devices. */

/** One piece of Canvas work from GET /api/v1/planner/items. */
export type CanvasItem = {
  kind: string; // assignment, quiz, discussion_topic, sub_assignment
  id: string; // plannable_id
  assignmentId: string; // plannable.assignment_id, for quizzes and graded discussions
  name: string;
  dueAt: string; // ISO instant
  course: string;
  finished: boolean; // handed in, excused, or ticked off in Canvas
};

const CANVAS_WORK = new Set(["assignment", "quiz", "discussion_topic", "sub_assignment"]);

export function canvasItemsFrom(raw: unknown): CanvasItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CanvasItem[] = [];
  for (const it of raw as any[]) {
    if (!it || typeof it !== "object" || !CANVAS_WORK.has(it.plannable_type)) continue;
    const p = it.plannable ?? {};
    const sub = it.submissions && typeof it.submissions === "object" ? it.submissions : null;
    // plannable_date is the due date only for work with an assignment behind
    // it; for an ungraded discussion it is just when it was posted.
    const dueAt = String(p.due_at ?? (sub ? it.plannable_date : "") ?? "");
    if (!dueAt || Number.isNaN(Date.parse(dueAt))) continue;
    out.push({
      kind: String(it.plannable_type),
      id: String(it.plannable_id ?? ""),
      assignmentId: p.assignment_id != null ? String(p.assignment_id) : "",
      name: String(p.title ?? p.name ?? "Canvas assignment"),
      dueAt,
      course: String(it.context_name ?? ""),
      // graded: a mark with no upload, e.g. work handed in on paper.
      finished: !!(sub?.submitted || sub?.excused || sub?.graded || it.planner_override?.marked_complete),
    });
  }
  return out;
}

/**
 * The reminder list with Canvas folded in. A planner task linked to Canvas
 * work stays as the student has it (their date, their tick), except that work
 * already handed in on Canvas is dropped. Canvas work the planner doesn't
 * have yet is added when it is due today or tomorrow in `tz`.
 */
export function withCanvas(due: Task[], blob: unknown, items: CanvasItem[], today: string, tz: string): Task[] {
  const all = (Array.isArray((blob as any)?.tasks) ? (blob as any).tasks : []) as Record<string, unknown>[];
  const key = (kind: string, id: unknown) => `${kind}:${String(id)}`;
  const known = new Set<string>();
  for (const t of all) {
    if (!t || typeof t !== "object") continue;
    if (t.canvasAssignmentId != null) known.add(key("assignment", t.canvasAssignmentId));
    if (t.canvasQuizId != null) known.add(key("quiz", t.canvasQuizId));
  }
  const keysOf = (c: CanvasItem) => [
    key(c.kind === "quiz" ? "quiz" : "assignment", c.id),
    ...(c.assignmentId ? [key("assignment", c.assignmentId)] : []),
  ];
  const finished = new Set(items.filter((c) => c.finished).flatMap(keysOf));
  const linked = (t: Record<string, unknown>) => [
    t.canvasAssignmentId != null ? key("assignment", t.canvasAssignmentId) : "",
    t.canvasQuizId != null ? key("quiz", t.canvasQuizId) : "",
  ].filter(Boolean);

  const kept = due.filter((t) => !linked(t as Record<string, unknown>).some((k) => finished.has(k)));
  const tomorrow = nextDay(today);
  const seen = new Set<string>();
  for (const c of items) {
    if (c.finished) continue;
    const ks = keysOf(c);
    if (ks.some((k) => known.has(k) || seen.has(k))) continue;
    const date = localDate(tz, new Date(c.dueAt));
    if (date !== today && date !== tomorrow) continue;
    ks.forEach((k) => seen.add(k));
    kept.push({ name: c.name, date, subject: c.course });
  }
  return kept.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function when(date: unknown, today: string): string {
  if (date === today) return "today";
  if (date === nextDay(today)) return "tomorrow";
  const d = new Date(`${String(date)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(date);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function nameOf(t: Task): string {
  const n = String(t.name ?? "").replace(/\s+/g, " ").trim();
  return (n || "Untitled task").slice(0, 120);
}

/** A short chat message listing tasks, e.g. for the daily reminder or /due. */
export function formatTaskList(tasks: Task[], today: string, heading: string, max = 10): string {
  if (!tasks.length) return "";
  const lines = tasks.slice(0, max).map((t) => `• ${nameOf(t)} (${when(t.date, today)})`);
  const extra = tasks.length - max;
  if (extra > 0) lines.push(`…and ${extra} more in Flux.`);
  return `${heading}\n${lines.join("\n")}`;
}

/** The lock-screen notification for the daily reminder. */
export function pushPayload(tasks: Task[], today: string) {
  const first = tasks[0];
  const more = tasks.length - 1;
  return {
    title: tasks.length === 1 ? "Due soon" : `${tasks.length} tasks due soon`,
    body: more > 0
      ? `${nameOf(first)} and ${more} more by tomorrow.`
      : `${nameOf(first)} — due ${when(first.date, today)}.`,
    tag: "flux-due-soon",
  };
}

function icalEsc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * The subscribe feed, built from the live planner so a phone calendar always
 * shows today's tasks — not whatever was there when the student last pressed
 * Publish. Each task is an all-day event with an alert the day before.
 */
export function buildIcs(blob: unknown, includeFocus: boolean): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Flux Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Flux Planner",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const t of openTasks(blob)) {
    if (typeof t.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) continue;
    const id = String(t.id ?? "").replace(/[^A-Za-z0-9._-]/g, "") || t.date;
    lines.push(
      "BEGIN:VEVENT",
      `UID:flux-task-${id}@fluxplanner`,
      `DTSTART;VALUE=DATE:${t.date.replace(/-/g, "")}`,
      `SUMMARY:${icalEsc(nameOf(t))}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Flux reminder",
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  if (includeFocus) {
    const b = (blob ?? {}) as Record<string, unknown>;
    const log = b.sessionLog ?? b.flux_session_log;
    (Array.isArray(log) ? log : []).forEach((s: any, i: number) => {
      const mins = parseInt(s?.mins, 10) || 0;
      if (!s || typeof s.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.date) || mins <= 0) return;
      const d = s.date.replace(/-/g, "");
      const subj = s.subject ? ` (${String(s.subject).slice(0, 60)})` : "";
      lines.push(
        "BEGIN:VEVENT",
        `UID:flux-focus-${d}-${i}@fluxplanner`,
        `DTSTART;VALUE=DATE:${d}`,
        `SUMMARY:${icalEsc(`Focus: ${mins} min${subj}`)}`,
        "END:VEVENT",
      );
    });
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

/** Link codes students type into a bot: short, unambiguous, no 0/O or 1/I. */
export function isLinkCode(s: string): boolean {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(s);
}
