/**
 * Talking to a school's Canvas from the server. canvas-proxy (the app's own
 * Canvas calls) and notify-push (the daily reminder) both go through the host
 * check here, so a saved Canvas address can never point a request at some
 * other server.
 */
// deno-lint-ignore-file no-explicit-any

export function isAllowedCanvasHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h || h.includes("..") || h.includes("/")) return false;
  const extra = (Deno.env.get("CANVAS_ALLOWED_HOSTS") || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (extra.includes(h)) return true;
  if (h.endsWith(".instructure.com") || h === "instructure.com") return true;
  if (h.endsWith(".canvaslms.com") || h === "canvaslms.com") return true;
  return false;
}

export function normalizeHost(raw: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  try {
    const u = s.includes("://") ? new URL(s) : new URL("https://" + s);
    return u.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

const PLANNER_TIMEOUT_MS = 10_000;

/**
 * The student's Canvas to-do list (assignments, quizzes, graded discussions)
 * between two instants, as Canvas returns it. Any failure (expired key,
 * Canvas down, odd host) gives null: the reminder then goes out from the
 * planner alone.
 */
export async function canvasPlannerItems(integrations: any, from: Date, to: Date): Promise<unknown[] | null> {
  const token = typeof integrations?.canvasToken === "string" ? integrations.canvasToken.trim() : "";
  const host = normalizeHost(String(integrations?.canvasHost ?? ""));
  if (!token || !host || !isAllowedCanvasHost(host)) return null;
  const q = new URLSearchParams({ start_date: from.toISOString(), end_date: to.toISOString(), per_page: "100" });
  const ctl = new AbortController();
  const tid = setTimeout(() => ctl.abort(), PLANNER_TIMEOUT_MS);
  try {
    const res = await fetch(`https://${host}/api/v1/planner/items?${q}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: ctl.signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(tid);
  }
}
