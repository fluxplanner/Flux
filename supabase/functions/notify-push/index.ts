/**
 * notify-push — the daily due-soon reminder, on every channel a student set up:
 * phone/browser notifications (flag enable_web_push) and the Telegram and
 * Discord bots (flag enable_chat_bots).
 *
 * Runs hourly (pg_cron → pg_net POST with x-cron-secret; see migration
 * 20261203120000_student_reminders.sql). Each student gets AT MOST ONE
 * reminder a day per channel, from REMIND_AT (default 15:00, after school)
 * onward, and only when something is due today or tomorrow. Each channel
 * remembers the day it last reminded (last_reminded_on), so later runs that
 * day skip it.
 *
 * Server-side guardrails (a stale client can never cause a 2am buzz):
 *   - flag registry kill switches (global default or the student's school)
 *   - settings.notifyDueSoon must not be false (existing Alerts setting)
 *   - quiet hours: settings.quiet + dndStart/dndEnd are honored; a student
 *     inside them is tried again next hour
 *   - overnight suppression: nothing sends from 21:00 to REMIND_AT
 *   - all times in PUSH_TZ (default America/Detroit, the pilot district)
 *   - dead push endpoints (404/410) and blocked Telegram chats are removed
 *
 * Canvas: a student who saved a Canvas key to their account also gets Canvas
 * work the planner hasn't imported yet, and loses work already handed in
 * (see withCanvas). `canvas` in the reply counts students whose Canvas
 * answered. CANVAS_REMINDERS=off turns this off.
 *
 * Env: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT,
 * TELEGRAM_BOT_TOKEN, DISCORD_BOT_TOKEN, optional PUSH_TZ, REMIND_AT,
 * CANVAS_REMINDERS.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { flagOnAnywhere, flagOnFor, sendDiscordDM, sendTelegram } from "../_shared/chat-send.ts";
import { canvasPlannerItems } from "../_shared/canvas.ts";
import {
  canvasItemsFrom,
  dueSoonFor,
  formatTaskList,
  localDate,
  localHM,
  pushPayload,
  remindersAllowed,
  withCanvas,
} from "../_shared/reminders.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@fluxplanner.app";
const PUSH_TZ = Deno.env.get("PUSH_TZ") ?? "America/Detroit";
const REMIND_AT = /^\d{2}:\d{2}$/.test(Deno.env.get("REMIND_AT") ?? "") ? Deno.env.get("REMIND_AT")! : "15:00";
/** Set CANVAS_REMINDERS=off to stop asking Canvas and remind from the planner alone. */
const CANVAS_ON = (Deno.env.get("CANVAS_REMINDERS") ?? "on") !== "off";

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  const secret = req.headers.get("x-cron-secret") ?? "";
  const auth = req.headers.get("authorization") ?? "";
  if (!(CRON_SECRET && secret === CRON_SECRET) && auth !== `Bearer ${SERVICE_ROLE}`) {
    return reply({ error: "unauthorized" }, 401);
  }

  const nowHM = localHM(PUSH_TZ);
  if (nowHM < REMIND_AT || nowHM >= "21:00") return reply({ ok: true, skipped: "not_reminder_time" });

  const sb = createClient(SUPABASE_URL, SERVICE_ROLE);
  const pushOn = !!(VAPID_PUBLIC && VAPID_PRIVATE) && await flagOnAnywhere(sb, "enable_web_push");
  const chatOn = await flagOnAnywhere(sb, "enable_chat_bots");
  if (!pushOn && !chatOn) return reply({ ok: true, skipped: "flag_off" });
  if (pushOn) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

  const today = localDate(PUSH_TZ);
  const notToday = `last_reminded_on.is.null,last_reminded_on.lt.${today}`;

  // Everyone with a channel that hasn't reminded them yet today.
  const byUser = new Map<string, { subs: any[]; links: any[] }>();
  const slot = (id: string) => {
    if (!byUser.has(id)) byUser.set(id, { subs: [], links: [] });
    return byUser.get(id)!;
  };
  if (pushOn) {
    const { data, error } = await sb.from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth").or(notToday);
    if (error) return reply({ error: error.message }, 500);
    (data ?? []).forEach((s) => slot(s.user_id).subs.push(s));
  }
  if (chatOn) {
    const { data, error } = await sb.from("flux_chat_links")
      .select("id, user_id, platform, external_id").or(notToday);
    if (error) return reply({ error: error.message }, 500);
    (data ?? []).forEach((l) => slot(l.user_id).links.push(l));
  }

  const counts = { push: 0, telegram: 0, discord: 0, pruned: 0, canvas: 0 };

  for (const [userId, { subs, links }] of byUser) {
    try {
      const { data: ud } = await sb.from("user_data").select("data").eq("id", userId).maybeSingle();
      const blob = ud?.data ?? {};
      if (!remindersAllowed(blob, nowHM)) continue;
      let due = dueSoonFor(blob, today, nowHM);
      if (CANVAS_ON && blob.integrations?.canvasToken) {
        // From yesterday to three days out: wide enough for any time zone's
        // "today" and "tomorrow"; withCanvas picks those two days.
        const now = Date.now();
        const raw = await canvasPlannerItems(blob.integrations, new Date(now - 864e5), new Date(now + 3 * 864e5));
        if (raw) {
          due = withCanvas(due, blob, canvasItemsFrom(raw), today, PUSH_TZ);
          counts.canvas++;
        }
      }
      if (!due.length) continue;

      if (subs.length && await flagOnFor(sb, "enable_web_push", userId)) {
        const payload = JSON.stringify(pushPayload(due, today));
        for (const s of subs) {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
            );
            counts.push++;
            await sb.from("push_subscriptions")
              .update({ last_ok_at: new Date().toISOString(), last_reminded_on: today }).eq("id", s.id);
          } catch (err: any) {
            const code = err?.statusCode ?? 0;
            if (code === 404 || code === 410) {
              await sb.from("push_subscriptions").delete().eq("id", s.id);
              counts.pruned++;
            }
          }
        }
      }

      if (links.length && await flagOnFor(sb, "enable_chat_bots", userId)) {
        const text = formatTaskList(due, today, "📚 Flux reminder — due soon:") +
          "\n\nSend /due to see the whole week.";
        for (const l of links) {
          const r = l.platform === "telegram"
            ? await sendTelegram(l.external_id, text)
            : await sendDiscordDM(l.external_id, text.replace("Send /due", "Use /due"));
          if (r === "sent") {
            counts[l.platform as "telegram" | "discord"]++;
            await sb.from("flux_chat_links").update({ last_reminded_on: today }).eq("id", l.id);
          } else if (r === "gone") {
            await sb.from("flux_chat_links").delete().eq("id", l.id);
            counts.pruned++;
          }
        }
      }
    } catch (e) {
      console.error("notify-push: user failed", e); // one user never blocks the batch
    }
  }

  return reply({ ok: true, ...counts });
});
