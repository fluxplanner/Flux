/**
 * ical-feed — a student's Flux tasks as a calendar that phones subscribe to.
 *
 * GET /ical-feed?t=<token>. The unguessable token in flux_ical_feeds is the
 * only proof needed, because calendar apps cannot sign in. That means this
 * function MUST be deployed with verify_jwt off — with it on, every calendar
 * app gets 401 and the subscription silently never fills.
 *
 * The feed is built from the live planner each time, so the calendar follows
 * the student's tasks without them pressing Publish again. ics_body (the old
 * snapshot) is only a fallback for an account with no planner data.
 */
import { serviceClient, corsHeaders } from "../_shared/auth.ts";
import { overDailyLimit } from "../_shared/rate-limit.ts";
import { buildIcs } from "../_shared/reminders.ts";

/** Calendar apps poll every 5–60 minutes; this only stops a runaway client. */
const DAILY_FETCHES = 500;

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders(origin) });
  }

  const url = new URL(req.url);
  const token = (url.searchParams.get("t") || url.searchParams.get("token") || "").trim();
  if (!token || token.length < 16) {
    return new Response("Not found", { status: 404, headers: corsHeaders(origin) });
  }
  if (await overDailyLimit("ical-feed", token.slice(0, 64), DAILY_FETCHES)) {
    return new Response("Too many requests", { status: 429, headers: corsHeaders(origin) });
  }

  const sb = serviceClient();
  const { data: feed, error } = await sb
    .from("flux_ical_feeds")
    .select("user_id, include_focus, ics_body")
    .eq("token", token)
    .maybeSingle();

  if (error || !feed) {
    return new Response("Not found", { status: 404, headers: corsHeaders(origin) });
  }

  const { data: ud } = await sb.from("user_data").select("data").eq("id", feed.user_id).maybeSingle();
  const body = ud?.data ? buildIcs(ud.data, feed.include_focus !== false) : feed.ics_body;
  if (!body) {
    return new Response("Not found", { status: 404, headers: corsHeaders(origin) });
  }

  return new Response(req.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="flux.ics"',
      "Cache-Control": "private, max-age=300",
      ...corsHeaders(origin),
    },
  });
});
