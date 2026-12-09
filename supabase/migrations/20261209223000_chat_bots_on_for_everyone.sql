-- Show Settings → Reminders (Discord) to every student, not one school.
--
-- The switch was on for the school "International Academy East" only. Most
-- accounts have no school saved and others spell it "IA East" or "IAE", so 3
-- of 105 accounts could see the page the Discord server tells them to open.
--
-- Rollback: UPDATE public.flux_feature_flags SET default_enabled = false
--            WHERE key = 'enable_chat_bots';
UPDATE public.flux_feature_flags
   SET default_enabled = true, updated_at = now()
 WHERE key = 'enable_chat_bots';
