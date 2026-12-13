/**
 * Mail out through a Gmail account over SMTP (Flux has no domain of its own
 * to send from). Port 465: Supabase Edge blocks outbound 25 and 587.
 *
 * Secrets: GMAIL_USER, GMAIL_APP_PASSWORD (a Google app password, which needs
 * 2-Step Verification on that account).
 */
import nodemailer from "npm:nodemailer@6.9.16";

export const GMAIL_USER = (Deno.env.get("GMAIL_USER") ?? "").trim();
// Google shows app passwords in groups of four; the spaces are not part of it.
const GMAIL_APP_PASSWORD = (Deno.env.get("GMAIL_APP_PASSWORD") ?? "").replace(/\s+/g, "");

export const canSendGmail = () => !!(GMAIL_USER && GMAIL_APP_PASSWORD);

let mailer: ReturnType<typeof nodemailer.createTransport> | null = null;
function transport() {
  mailer ??= nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
  });
  return mailer;
}

/** Sends one message; returns false (and logs under `label`) if it did not go. */
export async function sendGmail(
  label: string,
  mail: { to: string; subject: string; text: string; html?: string },
): Promise<boolean> {
  if (!canSendGmail()) return false;
  try {
    await transport().sendMail({ from: `Flux <${GMAIL_USER}>`, ...mail });
    return true;
  } catch (e) {
    console.error(`${label}: email`, e);
    return false;
  }
}
