/**
 * Talking to students outside Flux: Telegram and Discord messages, the
 * feature-flag check that gates them, and a short Flux AI answer for the bots.
 *
 * Used by notify-push (daily reminders) and chat-bot (replies). Secrets:
 * TELEGRAM_BOT_TOKEN, DISCORD_BOT_TOKEN, GROQ_API_KEY. A missing secret makes
 * that channel quietly do nothing, so one platform can go live before the other.
 */
// deno-lint-ignore-file no-explicit-any

/** Any service-role client (functions import supabase-js from esm.sh or jsr). */
type SupabaseClient = any;

const TELEGRAM_TOKEN = (Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "").trim();
const DISCORD_TOKEN = (Deno.env.get("DISCORD_BOT_TOKEN") ?? "").trim();

/** Telegram and Discord both cap a message near 2000–4096 characters. */
function clip(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/** On for this student: on for everyone, or on for their school. */
export async function flagOnFor(sb: SupabaseClient, key: string, userId: string): Promise<boolean> {
  const { data: flag } = await sb.from("flux_feature_flags")
    .select("default_enabled").eq("key", key).maybeSingle();
  if (flag?.default_enabled) return true;
  const { data: role } = await sb.from("user_roles")
    .select("school").eq("user_id", userId).maybeSingle();
  if (!role?.school) return false;
  const { data: school } = await sb.from("flux_school_feature_flags")
    .select("enabled").eq("flag_key", key).eq("school_key", role.school).maybeSingle();
  return !!school?.enabled;
}

/** On anywhere at all — the cheap kill-switch check before a batch run. */
export async function flagOnAnywhere(sb: SupabaseClient, key: string): Promise<boolean> {
  const { data: flag } = await sb.from("flux_feature_flags")
    .select("default_enabled").eq("key", key).maybeSingle();
  if (flag?.default_enabled) return true;
  const { count } = await sb.from("flux_school_feature_flags")
    .select("flag_key", { count: "exact", head: true })
    .eq("flag_key", key).eq("enabled", true);
  return (count ?? 0) > 0;
}

export type SendResult = "sent" | "gone" | "failed" | "off";

/** "gone" means the student blocked the bot or deleted the chat: unlink them. */
export async function sendTelegram(chatId: string, text: string): Promise<SendResult> {
  if (!TELEGRAM_TOKEN) return "off";
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: clip(text, 4000), disable_web_page_preview: true }),
    });
    if (res.ok) return "sent";
    if (res.status === 403) return "gone";
    console.warn("telegram send failed", res.status, (await res.text()).slice(0, 200));
    return "failed";
  } catch (e) {
    console.warn("telegram send error", e);
    return "failed";
  }
}

/**
 * A direct message from the Flux bot. Discord only allows this while the
 * student shares a server with the bot (the Flux server) and accepts DMs;
 * a 403 there is "failed" for today, but the link is kept because they may
 * rejoin — only a deleted account (404) unlinks.
 */
export async function sendDiscordDM(discordUserId: string, text: string): Promise<SendResult> {
  if (!DISCORD_TOKEN) return "off";
  const headers = { "Authorization": `Bot ${DISCORD_TOKEN}`, "Content-Type": "application/json" };
  try {
    const open = await fetch("https://discord.com/api/v10/users/@me/channels", {
      method: "POST",
      headers,
      body: JSON.stringify({ recipient_id: discordUserId }),
    });
    if (open.status === 404) return "gone";
    if (!open.ok) {
      console.warn("discord open DM failed", open.status);
      return "failed";
    }
    const channel = await open.json();
    const res = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ content: clip(text, 1900), allowed_mentions: { parse: [] } }),
    });
    if (res.ok) return "sent";
    console.warn("discord send failed", res.status, (await res.text()).slice(0, 200));
    return "failed";
  } catch (e) {
    console.warn("discord send error", e);
    return "failed";
  }
}

const AI_MODELS = ((Deno.env.get("CHAT_BOT_AI_MODELS") ?? "") || "openai/gpt-oss-120b,openai/gpt-oss-20b")
  .split(",").map((s) => s.trim()).filter(Boolean);

/**
 * A short answer to a student's question, knowing their upcoming tasks.
 * Returns null when the AI is unavailable; the caller says so in plain words.
 */
export async function askFluxAI(question: string, taskContext: string, today: string): Promise<string | null> {
  const key = (Deno.env.get("GROQ_API_KEY") ?? "").trim();
  if (!key) return null;
  const system =
    "You are Flux, a friendly study assistant texting a school student in a chat app. " +
    "Answer in at most 5 short sentences of plain text (no markdown tables or headings). " +
    "Help them plan, understand and study; do not write graded work for them to hand in. " +
    `Today is ${today}. Their upcoming tasks:\n${taskContext || "(none)"}`;
  for (const model of AI_MODELS) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          max_tokens: 500,
          temperature: 0.4,
          messages: [
            { role: "system", content: system },
            { role: "user", content: question.slice(0, 1500) },
          ],
        }),
      });
      if (!res.ok) {
        console.warn("chat-bot AI", model, res.status, (await res.text()).slice(0, 200));
        continue;
      }
      const data: any = await res.json();
      const text = String(data?.choices?.[0]?.message?.content ?? "").trim();
      if (text) return text;
    } catch (e) {
      console.warn("chat-bot AI error", model, e);
    }
  }
  return null;
}
