-- Lumen Companion: one copy of a patient's companion record per Flux account.
--
-- lumen-companion.html (Project Lumen, a Flux partner) keeps everything on
-- the device and, when someone signs in with their Flux account, also here,
-- so every phone signed in to that account sees the same record.
-- Client: public/js/flux-lumen-vault.mjs.
--
-- data is the companion's record: { v, meds, taken, appts, days, milestones,
-- gone }. It is health information stored as plain jsonb, NOT end-to-end
-- encrypted: row-level security keeps each row to its owner, but anyone with
-- database access can read it. The page says so before anyone signs in.
--
-- Access follows aorta_bp_records: nothing for anon, the four operations
-- signed-in people need, (select auth.uid()) evaluated once per query.

CREATE TABLE IF NOT EXISTS public.lumen_companion_records (
  user_id     UUID PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Years of doses, notes and appointments are well under 1 MB; 2 MB stops
  -- the table being used as free storage.
  CONSTRAINT lumen_companion_records_size CHECK (pg_column_size(data) <= 2000000),
  CONSTRAINT lumen_companion_records_shape CHECK (jsonb_typeof(data) = 'object' AND jsonb_typeof(data -> 'meds') = 'array')
);

COMMENT ON TABLE public.lumen_companion_records IS 'Lumen Companion: one patient record per Flux account (lumen-companion.html). Plain jsonb, owner-only by RLS.';

CREATE OR REPLACE FUNCTION public.lumen_companion_records_touch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lumen_companion_records_touch ON public.lumen_companion_records;
CREATE TRIGGER lumen_companion_records_touch
  BEFORE INSERT OR UPDATE ON public.lumen_companion_records
  FOR EACH ROW EXECUTE FUNCTION public.lumen_companion_records_touch();

ALTER TABLE public.lumen_companion_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.lumen_companion_records FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lumen_companion_records TO authenticated;

CREATE POLICY "lumen_companion_records_select_own"
  ON public.lumen_companion_records FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "lumen_companion_records_insert_own"
  ON public.lumen_companion_records FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "lumen_companion_records_update_own"
  ON public.lumen_companion_records FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "lumen_companion_records_delete_own"
  ON public.lumen_companion_records FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);
