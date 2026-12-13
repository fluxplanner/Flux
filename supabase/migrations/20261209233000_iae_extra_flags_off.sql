-- Keep features off that were only ever on in the database.
--
-- The app never read server switches after sign-in, so these ten, on for
-- "International Academy East", were never seen there. The app now reads
-- them; without this, that school's accounts would get all ten at once.
--
-- Rollback: the same UPDATE with enabled = true.
UPDATE public.flux_school_feature_flags
   SET enabled = false, updated_at = now()
 WHERE school_key = 'International Academy East'
   AND flag_key IN (
     'enable_ask_teacher', 'enable_counselor_caseload', 'enable_grade_gps',
     'enable_now_engine', 'enable_ops_health_panel', 'enable_school_ops',
     'enable_school_schedules', 'enable_seasons', 'enable_study_rooms_v2',
     'enable_sub_plans');
