-- JREP's schedule, editable from the portal (jrep-portal.html → Edit schedule).
--
-- Before this the cycle start, workshops, check-ins and conference day were
-- fixed in the page. Now they are rows: everyone signed in reads them, and
-- only people whose role has jrep:schedule (or jrep:director) change them.
-- The JREP role gets jrep:schedule here; the owner can take it away or give
-- it to another role in Owner Controls → Roles.

CREATE OR REPLACE FUNCTION public.flux_valid_permissions(p text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT coalesce(bool_and(x ~ '^(app:[a-z][a-z0-9_-]{0,39}|apps:all|tab:[a-zA-Z][a-zA-Z0-9_-]{0,39}|tabs:all|site:(maintenance|read_only)|posting:(lockdown|slow)|perk:tester|jrep:(mentor|director|schedule))$'), true)
  FROM unnest(p) AS x;
$function$;

UPDATE public.flux_roles
SET permissions = array_append(permissions, 'jrep:schedule')
WHERE name = 'JREP' AND 'app:jrep' = ANY (permissions) AND NOT ('jrep:schedule' = ANY (permissions));

CREATE OR REPLACE FUNCTION public.jrep_edits_schedule()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.flux_has_permission('jrep:schedule') OR public.flux_has_permission('jrep:director');
$$;

-- What the portal shows this person: { director, mentor, editor }.
CREATE OR REPLACE FUNCTION public.jrep_me()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'director', public.flux_has_permission('jrep:director'),
    'mentor', public.flux_has_permission('jrep:mentor') OR public.flux_has_permission('jrep:director'),
    'editor', public.jrep_edits_schedule());
$$;

-- One row: the cycle running now or next. is_final = false shows students
-- "dates are still being set".
CREATE TABLE IF NOT EXISTS public.jrep_cycle (
  id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  start_date  DATE NOT NULL,
  is_final    BOOLEAN NOT NULL DEFAULT false
);

-- class_id NULL = everyone. Times are wall-clock; no start_time = all day.
CREATE TABLE IF NOT EXISTS public.jrep_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  kind        TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('workshop', 'checkin', 'conference', 'event')),
  date        DATE NOT NULL,
  start_time  TIME,
  end_time    TIME,
  class_id    TEXT REFERENCES public.jrep_classes (id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time))
);
CREATE INDEX IF NOT EXISTS jrep_events_date ON public.jrep_events (date, start_time);
CREATE INDEX IF NOT EXISTS jrep_events_class ON public.jrep_events (class_id);

-- Change the cycle. p_move also shifts every event by as many days as the start moved.
CREATE OR REPLACE FUNCTION public.jrep_set_cycle(p_name text, p_start date, p_final boolean, p_move boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old date;
BEGIN
  IF NOT public.jrep_edits_schedule() THEN
    RAISE EXCEPTION 'Only the JREP team can change the schedule' USING ERRCODE = '42501';
  END IF;
  SELECT start_date INTO v_old FROM public.jrep_cycle WHERE id = 1 FOR UPDATE;
  UPDATE public.jrep_cycle SET name = btrim(p_name), start_date = p_start, is_final = coalesce(p_final, false) WHERE id = 1;
  IF p_move AND p_start <> v_old THEN
    UPDATE public.jrep_events SET date = date + (p_start - v_old) WHERE date IS NOT NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.jrep_edits_schedule(), public.jrep_set_cycle(text, date, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jrep_edits_schedule(), public.jrep_set_cycle(text, date, boolean, boolean) TO authenticated;

ALTER TABLE public.jrep_cycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jrep_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jrep_cycle, public.jrep_events FROM anon, authenticated;
GRANT SELECT ON public.jrep_cycle TO authenticated;
GRANT SELECT, DELETE ON public.jrep_events TO authenticated;
GRANT INSERT (title, kind, date, start_time, end_time, class_id), UPDATE (title, kind, date, start_time, end_time, class_id) ON public.jrep_events TO authenticated;

CREATE POLICY jrep_cycle_read ON public.jrep_cycle FOR SELECT TO authenticated USING (true);
CREATE POLICY jrep_events_read ON public.jrep_events FOR SELECT TO authenticated USING (true);
CREATE POLICY jrep_events_insert ON public.jrep_events FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.jrep_edits_schedule()));
CREATE POLICY jrep_events_update ON public.jrep_events FOR UPDATE TO authenticated
  USING ((SELECT public.jrep_edits_schedule())) WITH CHECK ((SELECT public.jrep_edits_schedule()));
CREATE POLICY jrep_events_delete ON public.jrep_events FOR DELETE TO authenticated
  USING ((SELECT public.jrep_edits_schedule()));

-- Start from the schedule the portal already showed, so nothing disappears.
-- The dates are placeholders until the JREP team sets their own.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.jrep_cycle) THEN RETURN; END IF;
  INSERT INTO public.jrep_cycle (id, name, start_date) VALUES (1, 'Cycle 01', '2027-02-01');
  INSERT INTO public.jrep_events (title, kind, date, start_time, end_time)
  SELECT 'JREP workshop: ' || t.title, 'workshop', DATE '2027-02-01' + (t.week - 1) * 7, '18:00', '19:00'
  FROM (VALUES (1, 'Kickoff & choosing a question'), (2, 'Hypotheses & finding sources'), (3, 'Investigating & logging findings'),
               (4, 'Writing your abstract'), (5, 'Building your talk'), (6, 'Dress rehearsal')) AS t (week, title);
  INSERT INTO public.jrep_events (title, kind, date, start_time, end_time, class_id)
  SELECT t.title || ' check-in', 'checkin', DATE '2027-02-01' + (w - 1) * 7 + t.day, '16:30', '17:15', t.id
  FROM (VALUES ('life', 'Life Sciences', 1), ('engineering', 'Engineering & Space', 1), ('physical', 'Physical & Env.', 2),
               ('behavioral', 'Behavioral & Social', 2), ('humanities', 'Humanities', 3), ('economics', 'Economics', 3)) AS t (id, title, day),
       generate_series(1, 5) AS w;
  INSERT INTO public.jrep_events (title, kind, date, start_time, end_time)
  VALUES ('JREP Conference', 'conference', DATE '2027-02-01' + 40, '10:00', '14:00');
END;
$$;
