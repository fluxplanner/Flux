-- Student reminders: Telegram + Discord chat bots, once-a-day due-soon
-- reminders, and the hourly schedule that sends them.
--
-- A student links a chat account by asking Flux for a one-time code
-- (flux_new_chat_link_code) and sending it to the bot. The chat-bot edge
-- function (service role) redeems the code into flux_chat_links. notify-push
-- runs hourly and sends each student at most one reminder a day, on every
-- channel they set up (phone notifications, Telegram, Discord).
--
-- Rollback:
--   SELECT cron.unschedule('flux-notify-push');
--   DROP FUNCTION IF EXISTS public.flux_new_chat_link_code(text);
--   DROP TABLE IF EXISTS public.flux_chat_link_codes;
--   DROP TABLE IF EXISTS public.flux_chat_links;
--   ALTER TABLE public.push_subscriptions DROP COLUMN IF EXISTS last_reminded_on;
--   DELETE FROM public.flux_feature_flags WHERE key = 'enable_chat_bots';
--   DELETE FROM public.flux_feature_flags WHERE key = 'enable_chat_bot_ai';

CREATE TABLE IF NOT EXISTS public.flux_chat_links (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform         TEXT NOT NULL CHECK (platform IN ('telegram', 'discord')),
  -- Telegram chat id, or Discord user id.
  external_id      TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Local date of the last daily reminder, so the hourly job sends once a day.
  last_reminded_on DATE,
  UNIQUE (platform, external_id),
  UNIQUE (user_id, platform)
);

ALTER TABLE public.flux_chat_links ENABLE ROW LEVEL SECURITY;

-- Students see and remove their own links. Only the bot (service role)
-- creates them, after the student proves the chat account with a code.
DROP POLICY IF EXISTS "flux_chat_links_owner_read" ON public.flux_chat_links;
CREATE POLICY "flux_chat_links_owner_read" ON public.flux_chat_links
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "flux_chat_links_owner_delete" ON public.flux_chat_links;
CREATE POLICY "flux_chat_links_owner_delete" ON public.flux_chat_links
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- One-time link codes. No policies: only the RPC below and the service role
-- touch this table.
CREATE TABLE IF NOT EXISTS public.flux_chat_link_codes (
  code       TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform   TEXT NOT NULL CHECK (platform IN ('telegram', 'discord')),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_flux_chat_link_codes_user ON public.flux_chat_link_codes(user_id);
ALTER TABLE public.flux_chat_link_codes ENABLE ROW LEVEL SECURITY;

-- A fresh 8-character code for the signed-in student, valid 15 minutes.
-- Replaces any earlier code they had for the same platform.
CREATE OR REPLACE FUNCTION public.flux_new_chat_link_code(p_platform TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  uid UUID := auth.uid();
  alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes BYTEA;
  c TEXT;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_platform NOT IN ('telegram', 'discord') THEN
    RAISE EXCEPTION 'unknown platform' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.flux_chat_link_codes
    WHERE expires_at < NOW() OR (user_id = uid AND platform = p_platform);
  LOOP
    bytes := gen_random_bytes(8);
    c := '';
    FOR i IN 0..7 LOOP
      c := c || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    END LOOP;
    BEGIN
      INSERT INTO public.flux_chat_link_codes (code, user_id, platform, expires_at)
      VALUES (c, uid, p_platform, NOW() + INTERVAL '15 minutes');
      RETURN c;
    EXCEPTION WHEN unique_violation THEN
      -- 32^8 codes; a clash is near impossible, but try again if it happens.
    END;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.flux_new_chat_link_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.flux_new_chat_link_code(TEXT) TO authenticated;

-- Phone notifications also go out once a day now (they were hourly).
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS last_reminded_on DATE;

INSERT INTO public.flux_feature_flags (key, description, default_enabled, category) VALUES
  ('enable_chat_bots', 'Telegram + Discord bots: daily due-soon reminders and /due', false, 'student'),
  ('enable_chat_bot_ai', 'Let the Telegram/Discord bots answer questions with Flux AI', false, 'student')
ON CONFLICT (key) DO NOTHING;

-- Hourly sender. notify-push skips itself while its flags are off, so having
-- the schedule in place early is harmless. The secret lives in Vault
-- (name flux_cron_secret) and must equal the CRON_SECRET function secret.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'flux-notify-push') THEN
    PERFORM cron.unschedule('flux-notify-push');
  END IF;
  PERFORM cron.schedule('flux-notify-push', '5 * * * *', $job$
    SELECT net.http_post(
      url := 'https://lfigdijuqmbensebnevo.supabase.co/functions/v1/notify-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'flux_cron_secret')),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000)
  $job$);
END $$;
