#!/usr/bin/env node
/**
 * Tells Discord which slash commands the Flux bot has. Run once after
 * creating the bot, and again whenever this list changes:
 *
 *   DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node scripts/discord-register-commands.mjs
 *
 * The commands are answered by supabase/functions/chat-bot (/discord).
 * They work in the Flux server and in a DM with the bot; replies are only
 * visible to the student who asked.
 */
const appId = (process.env.DISCORD_APP_ID || '').trim();
const token = (process.env.DISCORD_BOT_TOKEN || '').trim();
if (!appId || !token) {
  console.error('Set DISCORD_APP_ID and DISCORD_BOT_TOKEN first.');
  process.exit(1);
}

const STRING = 3;
const everywhere = { integration_types: [0], contexts: [0, 1] }; // server + bot DM

const commands = [
  {
    name: 'link',
    description: 'Connect your Flux account with the code from Settings → Reminders',
    options: [{ type: STRING, name: 'code', description: 'The 8-character code Flux shows you', required: true, min_length: 8, max_length: 8 }],
    ...everywhere,
  },
  { name: 'due', description: "What's due in the next 7 days", ...everywhere },
  {
    name: 'ask',
    description: 'Ask Flux a study question',
    options: [{ type: STRING, name: 'question', description: 'Your question', required: true, max_length: 1500 }],
    ...everywhere,
  },
  { name: 'unlink', description: 'Stop Flux reminders and disconnect your account', ...everywhere },
  { name: 'help', description: 'What the Flux bot can do', ...everywhere },
];

const res = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(commands),
});
if (!res.ok) {
  console.error(`Discord said ${res.status}: ${await res.text()}`);
  process.exit(1);
}
console.log(`Registered ${commands.length} commands: ${commands.map((c) => '/' + c.name).join(' ')}`);
