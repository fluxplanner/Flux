-- Cycle 01 dates from the JREP team's program doc: orientation Feb 6, weekly
-- check-ins Feb 20 to Mar 20, conference Mar 27. That is eight calendar weeks,
-- so classwork may now sit in weeks 1 to 8.

ALTER TABLE public.jrep_assignments DROP CONSTRAINT IF EXISTS jrep_assignments_week_check;
ALTER TABLE public.jrep_assignments ADD CONSTRAINT jrep_assignments_week_check CHECK (week BETWEEN 1 AND 8);

-- Replace the placeholder schedule, but only if nobody has changed it yet.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.jrep_cycle WHERE start_date = '2027-02-01' AND NOT is_final)
     OR (SELECT count(*) FROM public.jrep_events) <> 37
     OR (SELECT count(DISTINCT created_at) FROM public.jrep_events) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.jrep_events WHERE title = 'JREP Conference' AND date = '2027-03-13') THEN
    RAISE NOTICE 'JREP schedule already edited; dates left alone';
    RETURN;
  END IF;
  DELETE FROM public.jrep_events;
  -- Times and the conference location are still to be announced, so is_final stays false.
  UPDATE public.jrep_cycle SET start_date = '2027-02-06' WHERE id = 1;
  INSERT INTO public.jrep_events (title, kind, date) VALUES
    ('Orientation meeting', 'workshop', '2027-02-06'),
    ('Weekly check-in: Creating a research question', 'checkin', '2027-02-20'),
    ('Weekly check-in: Designing an experiment', 'checkin', '2027-02-27'),
    ('Weekly check-in: Collecting data', 'checkin', '2027-03-06'),
    ('Weekly check-in: Making sense of your data', 'checkin', '2027-03-13'),
    ('Weekly check-in: Final discussion', 'checkin', '2027-03-20'),
    ('JREP Conference', 'conference', '2027-03-27');
END;
$$;
