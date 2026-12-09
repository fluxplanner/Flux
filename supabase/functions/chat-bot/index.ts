/**
 * chat-bot — the Flux bot on Telegram and Discord.
 *
 * Students link a chat account with a one-time code from Flux
 * (Settings → Reminders), then can ask what's due and, when
 * enable_chat_bot_ai is on, ask Flux AI questions. The daily reminder itself
 * is sent by notify-push.
 *
 *   POST /chat-bot/telegram  Telegram webhook. Proven by the
 *                            X-Telegram-Bot-Api-Secret-Token header, which
 *                            must equal TELEGRAM_WEBHOOK_SECRET.
 *   POST /chat-bot/discord   Discord interactions endpoint. Proven by the
 *                            Ed25519 signature against DISCORD_PUBLIC_KEY.
 *
 * Deployed with verify_jwt off: neither platform can send a Supabase login.
 * Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, DISCORD_PUBLIC_KEY,
 * DISCORD_BOT_TOKEN, DISCORD_APP_ID, GROQ_API_KEY, optional PUSH_TZ.
 */
// deno-lint-ignore-file no-explicit-any
import { serviceClient } from "../_shared/auth.ts";
import { overDailyLimit } from "../_shared/rate-limit.ts";
import { askFluxAI, flagOnFor, sendTelegram } from "../_shared/chat-send.ts";
import { formatTaskList, isLinkCode, localDate, nextDay, tasksBetween } from "../_shared/reminders.ts";

const TELEGRAM_WEBHOOK_SECRET = (Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "").trim();
const DISCORD_PUBLIC_KEY = (Deno.env.get("DISCORD_PUBLIC_KEY") ?? "").trim();
const DISCORD_APP_ID = (Deno.env.get("DISCORD_APP_ID") ?? "").trim();
const TZ = Deno.env.get("PUSH_TZ") ?? "America/Detroit";

/** Messages a single chat account may send per day, and AI questions per student. */
const DAILY_MESSAGES = 150;
const DAILY_AI = 25;

type Platform = "telegram" | "discord";

const HELP =
  "Flux bot commands:\n" +
  "/due — what's due this week\n" +
  "/stop — stop reminders and unlink this chat\n" +
  "Every afternoon I'll message you if something is due today or tomorrow.";

const NOT_LINKED =
  "This chat isn't connected to Flux yet. In Flux, open Settings → Reminders, " +
  "pick this app, and send me the 8-letter code it shows.";

async function equalSecret(given: string, expected: string): Promise<boolean> {
  if (!expected || !given) return false;
  // Compare digests so the time taken says nothing about how much matched.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function hexBytes(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function discordSignatureOk(req: Request, body: string): Promise<boolean> {
  const sig = req.headers.get("x-signature-ed25519") ?? "";
  const ts = req.headers.get("x-signature-timestamp") ?? "";
  if (!DISCORD_PUBLIC_KEY || !/^[0-9a-f]{128}$/i.test(sig) || !ts) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hexBytes(DISCORD_PUBLIC_KEY), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hexBytes(sig), new TextEncoder().encode(ts + body));
  } catch (e) {
    console.warn("discord signature check failed", e);
    return false;
  }
}

/* ── Shared actions (both platforms) ── */

async function linkedUser(sb: any, platform: Platform, externalId: string): Promise<string | null> {
  const { data } = await sb.from("flux_chat_links")
    .select("user_id").eq("platform", platform).eq("external_id", externalId).maybeSingle();
  return data?.user_id ?? null;
}

async function redeemCode(sb: any, platform: Platform, externalId: string, raw: string): Promise<string> {
  const code = raw.trim().toUpperCase();
  if (!isLinkCode(code)) return "That doesn't look like a Flux code. It's 8 letters and numbers, from Settings → Reminders.";
  const { data: row } = await sb.from("flux_chat_link_codes")
    .select("user_id, expires_at").eq("code", code).eq("platform", platform).maybeSingle();
  if (!row || Date.parse(row.expires_at) < Date.now()) {
    return "That code didn't work or has expired. Get a new one in Flux → Settings → Reminders.";
  }
  await sb.from("flux_chat_link_codes").delete().eq("code", code);
  if (!(await flagOnFor(sb, "enable_chat_bots", row.user_id))) {
    return "Flux reminders in chat aren't switched on for your school yet.";
  }
  // One chat per student per app, and one student per chat.
  await sb.from("flux_chat_links").delete().eq("platform", platform).eq("external_id", externalId);
  await sb.from("flux_chat_links").delete().eq("platform", platform).eq("user_id", row.user_id);
  const { error } = await sb.from("flux_chat_links")
    .insert({ user_id: row.user_id, platform, external_id: externalId });
  if (error) {
    console.error("chat-bot link insert failed", error.message);
    return "Something went wrong connecting your account. Please try again in a minute.";
  }
  return "Connected to Flux! ✅ I'll message you each afternoon when something is due today or tomorrow.\n\n" + HELP;
}

async function loadBlob(sb: any, userId: string): Promise<any> {
  const { data } = await sb.from("user_data").select("data").eq("id", userId).maybeSingle();
  return data?.data ?? {};
}

function daysAhead(today: string, n: number): string {
  let d = today;
  for (let i = 0; i < n; i++) d = nextDay(d);
  return d;
}

async function dueThisWeek(sb: any, userId: string): Promise<string> {
  const today = localDate(TZ);
  const tasks = tasksBetween(await loadBlob(sb, userId), today, daysAhead(today, 6));
  return formatTaskList(tasks, today, "Due in the next 7 days:", 15) || "Nothing due in the next 7 days. 🎉";
}

async function unlink(sb: any, platform: Platform, externalId: string): Promise<string> {
  await sb.from("flux_chat_links").delete().eq("platform", platform).eq("external_id", externalId);
  return "Done — this chat is no longer connected to Flux, and reminders here have stopped.";
}

async function answer(sb: any, userId: string, question: string): Promise<string> {
  if (!(await flagOnFor(sb, "enable_chat_bot_ai", userId))) {
    return "I can't answer questions here yet. Try /due, or ask inside Flux.";
  }
  if (!question.trim()) return "Ask me something, like \"how should I study for my bio test?\"";
  if (await overDailyLimit("chat-bot-ai", userId, DAILY_AI)) {
    return "That's all the questions I can answer today. Try again tomorrow!";
  }
  const today = localDate(TZ);
  const context = formatTaskList(tasksBetween(await loadBlob(sb, userId), today, daysAhead(today, 13)), today, "", 20);
  const reply = await askFluxAI(question, context, today);
  return reply ?? "Flux AI isn't reachable right now. Please try again in a bit.";
}

/* ── Telegram ── */

async function telegram(req: Request): Promise<Response> {
  if (!(await equalSecret(req.headers.get("x-telegram-bot-api-secret-token") ?? "", TELEGRAM_WEBHOOK_SECRET))) {
    return new Response("unauthorized", { status: 401 });
  }
  let update: any = {};
  try { update = await req.json(); } catch { /* ignore */ }
  const msg = update?.message;
  // Private chats only: a bot added to a group never reads or posts there.
  if (!msg || msg?.chat?.type !== "private" || typeof msg.text !== "string") return new Response("ok");
  const chatId = String(msg.chat.id);
  if (await overDailyLimit("chat-bot", `tg:${chatId}`, DAILY_MESSAGES)) return new Response("ok");

  const sb = serviceClient();
  const text = msg.text.trim();
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, "");
  const arg = rest.join(" ");

  let reply: string;
  if ((cmd === "/start" || cmd === "/link") && arg) reply = await redeemCode(sb, "telegram", chatId, arg);
  else if (isLinkCode(text.toUpperCase())) reply = await redeemCode(sb, "telegram", chatId, text);
  else if (cmd === "/start") {
    reply = (await linkedUser(sb, "telegram", chatId)) ? HELP : "Hi! I'm the Flux bot. " + NOT_LINKED;
  } else if (cmd === "/help") reply = HELP;
  else if (cmd === "/stop" || cmd === "/unlink") reply = await unlink(sb, "telegram", chatId);
  else {
    const userId = await linkedUser(sb, "telegram", chatId);
    if (!userId) reply = NOT_LINKED;
    else if (cmd === "/due") reply = await dueThisWeek(sb, userId);
    else if (cmd.startsWith("/")) reply = HELP;
    else reply = await answer(sb, userId, text);
  }
  await sendTelegram(chatId, reply);
  return new Response("ok");
}

/* ── Discord ── */

const EPHEMERAL = 64;
const DISCORD_HELP =
  "Flux bot commands:\n" +
  "/due — what's due this week\n" +
  "/ask — ask Flux a study question\n" +
  "/unlink — stop reminders\n" +
  "Every afternoon I'll DM you if something is due today or tomorrow.";

function discordReply(content: string) {
  return Response.json({
    type: 4,
    data: { content: content.slice(0, 1900), flags: EPHEMERAL, allowed_mentions: { parse: [] } },
  });
}

/** Runs one slash command and returns the reply. */
async function runCommand(ix: any, discordUserId: string): Promise<string> {
  if (await overDailyLimit("chat-bot", `dc:${discordUserId}`, DAILY_MESSAGES)) {
    return "That's a lot of messages today — try again tomorrow.";
  }
  const sb = serviceClient();
  const name = String(ix.data?.name ?? "");
  const opt = (n: string) => String((ix.data?.options ?? []).find((o: any) => o.name === n)?.value ?? "");

  if (name === "link") {
    return (await redeemCode(sb, "discord", discordUserId, opt("code"))).replace(HELP, DISCORD_HELP);
  }
  if (name === "unlink") return await unlink(sb, "discord", discordUserId);

  const userId = await linkedUser(sb, "discord", discordUserId);
  if (!userId) return NOT_LINKED.replace("send me the 8-letter code it shows", "then use /link with the code it shows");
  if (name === "due") return await dueThisWeek(sb, userId);
  if (name === "ask") return await answer(sb, userId, opt("question"));
  return DISCORD_HELP;
}

/**
 * Fills in a "thinking…" reply. Discord answers 404 until it has processed our
 * first response, which a quick command can beat, so try a few times.
 */
async function finishReply(ix: any, content: string): Promise<void> {
  const appId = String(ix.application_id ?? "") || DISCORD_APP_ID;
  let last = "";
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500 * i));
    try {
      const res = await fetch(`https://discord.com/api/v10/webhooks/${appId}/${ix.token}/messages/@original`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }),
      });
      if (res.ok) return;
      last = String(res.status);
    } catch (e) {
      last = e instanceof Error ? e.name : "error"; // never the URL: it holds the reply token
    }
  }
  console.error("discord reply failed", last);
}

async function discord(req: Request): Promise<Response> {
  const body = await req.text();
  if (!(await discordSignatureOk(req, body))) return new Response("invalid request signature", { status: 401 });
  let ix: any = {};
  try { ix = JSON.parse(body); } catch { return new Response("bad request", { status: 400 }); }

  if (ix.type === 1) return Response.json({ type: 1 }); // Discord's endpoint check.
  const discordUserId = String(ix.member?.user?.id ?? ix.user?.id ?? "");
  if (ix.type !== 2 || !discordUserId || ix.data?.name === "help") return discordReply(DISCORD_HELP);

  /* Discord shows "The application did not respond" after 3 seconds, even if
     the command then works: a slow database once linked an account 20 seconds
     after Discord had said it failed. So say "thinking…" now, always, and fill
     the answer in when it is ready. */
  const work = runCommand(ix, discordUserId).catch((e) => {
    console.error("discord command failed", e);
    return "Something went wrong. Please try again in a minute.";
  }).then((content) => finishReply(ix, content));
  (globalThis as any).EdgeRuntime?.waitUntil?.(work);
  return Response.json({ type: 5, data: { flags: EPHEMERAL } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const path = new URL(req.url).pathname;
  try {
    if (path.endsWith("/telegram")) return await telegram(req);
    if (path.endsWith("/discord")) return await discord(req);
  } catch (e) {
    console.error("chat-bot error", e);
    // Telegram retries non-2xx; never let one bad update jam its queue.
    if (path.endsWith("/telegram")) return new Response("ok");
    return new Response("error", { status: 500 });
  }
  return new Response("Not found", { status: 404 });
});
