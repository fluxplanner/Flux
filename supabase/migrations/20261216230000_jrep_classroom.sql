-- JREP (Junior Research Exposure Program), a Flux partner: the classroom
-- behind jrep-portal.html. Client: public/js/flux-jrep-vault.mjs.
--
-- One class per research track (seeded below). People join a class with its
-- six-letter code through jrep_join(). Who teaches is decided by the Flux
-- owner, not by JREP: Owner Controls → Roles gives a role the permission
-- jrep:mentor (joins a class as its mentor) or jrep:director (sees and
-- teaches every class). Everyone else who joins is a student.
--
-- What people can see:
--   a class, its members, posts, comments and assignments — its members and directors
--   a submission — the student who made it, and the class's mentors and directors
-- Grades are written only by jrep_grade(), which checks the grader teaches
-- the class; students cannot set their own. Nothing is granted to anon.

-- The role permissions Owner Controls may hand out, now with JREP's two.
CREATE OR REPLACE FUNCTION public.flux_valid_permissions(p text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT coalesce(bool_and(x ~ '^(app:[a-z][a-z0-9_-]{0,39}|apps:all|tab:[a-zA-Z][a-zA-Z0-9_-]{0,39}|tabs:all|site:(maintenance|read_only)|posting:(lockdown|slow)|perk:tester|jrep:(mentor|director))$'), true)
  FROM unnest(p) AS x;
$function$;

CREATE TABLE IF NOT EXISTS public.jrep_classes (
  id          TEXT PRIMARY KEY CHECK (id ~ '^[a-z]{2,20}$'),
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  code        TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-hj-km-np-z2-9]{6}$'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.jrep_members (
  class_id   TEXT NOT NULL REFERENCES public.jrep_classes (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('student', 'mentor')),
  name       TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  grade      TEXT CHECK (grade IS NULL OR grade ~ '^[5-9]$'),
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (class_id, user_id)
);
CREATE INDEX IF NOT EXISTS jrep_members_user ON public.jrep_members (user_id);

CREATE TABLE IF NOT EXISTS public.jrep_posts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id    TEXT NOT NULL REFERENCES public.jrep_classes (id) ON DELETE CASCADE,
  author_id   UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  body        TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS jrep_posts_class ON public.jrep_posts (class_id, created_at DESC);
CREATE INDEX IF NOT EXISTS jrep_posts_author ON public.jrep_posts (author_id);

CREATE TABLE IF NOT EXISTS public.jrep_comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id     UUID NOT NULL REFERENCES public.jrep_posts (id) ON DELETE CASCADE,
  class_id    TEXT NOT NULL REFERENCES public.jrep_classes (id) ON DELETE CASCADE,
  author_id   UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  body        TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS jrep_comments_post ON public.jrep_comments (post_id, created_at);
CREATE INDEX IF NOT EXISTS jrep_comments_class ON public.jrep_comments (class_id);
CREATE INDEX IF NOT EXISTS jrep_comments_author ON public.jrep_comments (author_id);

CREATE TABLE IF NOT EXISTS public.jrep_assignments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id    TEXT NOT NULL REFERENCES public.jrep_classes (id) ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 140),
  details     TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 4000),
  due         DATE NOT NULL,
  points      INT NOT NULL DEFAULT 10 CHECK (points BETWEEN 0 AND 1000),
  week        SMALLINT NOT NULL DEFAULT 1 CHECK (week BETWEEN 1 AND 6),
  created_by  UUID DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS jrep_assignments_class ON public.jrep_assignments (class_id, due);
CREATE INDEX IF NOT EXISTS jrep_assignments_created_by ON public.jrep_assignments (created_by);

CREATE TABLE IF NOT EXISTS public.jrep_submissions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id  UUID NOT NULL REFERENCES public.jrep_assignments (id) ON DELETE CASCADE,
  class_id       TEXT NOT NULL REFERENCES public.jrep_classes (id) ON DELETE CASCADE,
  student_id     UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  link           TEXT NOT NULL DEFAULT '' CHECK (link = '' OR (link ~ '^https?://\S+$' AND char_length(link) <= 500)),
  note           TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  submitted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  grade          INT CHECK (grade IS NULL OR grade >= 0),
  feedback       TEXT NOT NULL DEFAULT '' CHECK (char_length(feedback) <= 2000),
  graded_at      TIMESTAMPTZ,
  UNIQUE (assignment_id, student_id),
  CHECK (link <> '' OR btrim(note) <> '')
);
CREATE INDEX IF NOT EXISTS jrep_submissions_class ON public.jrep_submissions (class_id);
CREATE INDEX IF NOT EXISTS jrep_submissions_student ON public.jrep_submissions (student_id);

COMMENT ON TABLE public.jrep_classes IS 'JREP partner classroom (jrep-portal.html): one class per research track.';

/* ── who may do what ── */

CREATE OR REPLACE FUNCTION public.jrep_can_read(p_class text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.jrep_members m WHERE m.class_id = p_class AND m.user_id = auth.uid())
    OR public.flux_has_permission('jrep:director'));
$$;

CREATE OR REPLACE FUNCTION public.jrep_teaches(p_class text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.jrep_members m WHERE m.class_id = p_class AND m.user_id = auth.uid() AND m.role = 'mentor')
    OR public.flux_has_permission('jrep:director'));
$$;

-- What the portal shows this person: { director, mentor }.
CREATE OR REPLACE FUNCTION public.jrep_me()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'director', public.flux_has_permission('jrep:director'),
    'mentor', public.flux_has_permission('jrep:mentor') OR public.flux_has_permission('jrep:director'));
$$;

-- Join a class by its code. Mentor if a role says so, otherwise student.
CREATE OR REPLACE FUNCTION public.jrep_join(p_code text, p_name text, p_grade text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_class text;
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_class FROM public.jrep_classes WHERE code = lower(btrim(p_code));
  IF v_class IS NULL THEN RAISE EXCEPTION 'No class has that code' USING ERRCODE = 'P0002'; END IF;
  v_role := CASE WHEN public.flux_has_permission('jrep:mentor') OR public.flux_has_permission('jrep:director') THEN 'mentor' ELSE 'student' END;
  INSERT INTO public.jrep_members (class_id, user_id, role, name, grade)
  VALUES (v_class, auth.uid(), v_role, btrim(p_name), CASE WHEN v_role = 'student' THEN nullif(btrim(p_grade), '') END)
  ON CONFLICT (class_id, user_id) DO UPDATE SET name = EXCLUDED.name, grade = EXCLUDED.grade, role = EXCLUDED.role;
  RETURN v_class;
END;
$$;

-- Grade a submission (mentors of that class and directors only).
CREATE OR REPLACE FUNCTION public.jrep_grade(p_submission uuid, p_grade int, p_feedback text DEFAULT '')
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_class text;
  v_points int;
BEGIN
  SELECT s.class_id, a.points INTO v_class, v_points
  FROM public.jrep_submissions s JOIN public.jrep_assignments a ON a.id = s.assignment_id
  WHERE s.id = p_submission;
  IF v_class IS NULL OR NOT public.jrep_teaches(v_class) THEN
    RAISE EXCEPTION 'Only this class''s mentors can grade' USING ERRCODE = '42501';
  END IF;
  IF p_grade IS NULL OR p_grade < 0 OR p_grade > v_points THEN
    RAISE EXCEPTION 'Grade must be between 0 and %', v_points USING ERRCODE = '22023';
  END IF;
  UPDATE public.jrep_submissions
  SET grade = p_grade, feedback = left(coalesce(p_feedback, ''), 2000), graded_at = pg_catalog.now()
  WHERE id = p_submission;
END;
$$;

REVOKE ALL ON FUNCTION public.jrep_can_read(text), public.jrep_teaches(text),
  public.jrep_me(), public.jrep_join(text, text, text), public.jrep_grade(uuid, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jrep_can_read(text), public.jrep_teaches(text),
  public.jrep_me(), public.jrep_join(text, text, text), public.jrep_grade(uuid, int, text) TO authenticated;

/* ── row-level security ── */

ALTER TABLE public.jrep_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jrep_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jrep_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jrep_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jrep_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jrep_submissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.jrep_classes, public.jrep_members, public.jrep_posts, public.jrep_comments,
  public.jrep_assignments, public.jrep_submissions FROM anon, authenticated;

GRANT SELECT ON public.jrep_classes TO authenticated;
GRANT SELECT, DELETE ON public.jrep_members TO authenticated;
GRANT UPDATE (name, grade) ON public.jrep_members TO authenticated;
GRANT SELECT, DELETE ON public.jrep_posts, public.jrep_comments TO authenticated;
GRANT INSERT (class_id, body) ON public.jrep_posts TO authenticated;
GRANT INSERT (post_id, class_id, body) ON public.jrep_comments TO authenticated;
GRANT SELECT, DELETE ON public.jrep_assignments TO authenticated;
GRANT INSERT (class_id, title, details, due, points, week), UPDATE (title, details, due, points, week) ON public.jrep_assignments TO authenticated;
GRANT SELECT, DELETE ON public.jrep_submissions TO authenticated;
GRANT INSERT (assignment_id, class_id, link, note), UPDATE (link, note) ON public.jrep_submissions TO authenticated;

CREATE POLICY jrep_classes_read ON public.jrep_classes FOR SELECT TO authenticated
  USING (public.jrep_can_read(id));

CREATE POLICY jrep_members_read ON public.jrep_members FOR SELECT TO authenticated
  USING (public.jrep_can_read(class_id));
CREATE POLICY jrep_members_update_own ON public.jrep_members FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY jrep_members_leave_or_remove ON public.jrep_members FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.jrep_teaches(class_id));

CREATE POLICY jrep_posts_read ON public.jrep_posts FOR SELECT TO authenticated
  USING (public.jrep_can_read(class_id));
CREATE POLICY jrep_posts_write ON public.jrep_posts FOR INSERT TO authenticated
  WITH CHECK (author_id = (SELECT auth.uid()) AND public.jrep_can_read(class_id));
CREATE POLICY jrep_posts_delete ON public.jrep_posts FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()) OR public.jrep_teaches(class_id));

CREATE POLICY jrep_comments_read ON public.jrep_comments FOR SELECT TO authenticated
  USING (public.jrep_can_read(class_id));
CREATE POLICY jrep_comments_write ON public.jrep_comments FOR INSERT TO authenticated
  WITH CHECK (author_id = (SELECT auth.uid()) AND public.jrep_can_read(class_id)
    AND EXISTS (SELECT 1 FROM public.jrep_posts p WHERE p.id = post_id AND p.class_id = jrep_comments.class_id));
CREATE POLICY jrep_comments_delete ON public.jrep_comments FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()) OR public.jrep_teaches(class_id));

CREATE POLICY jrep_assignments_read ON public.jrep_assignments FOR SELECT TO authenticated
  USING (public.jrep_can_read(class_id));
CREATE POLICY jrep_assignments_insert ON public.jrep_assignments FOR INSERT TO authenticated
  WITH CHECK (public.jrep_teaches(class_id));
CREATE POLICY jrep_assignments_update ON public.jrep_assignments FOR UPDATE TO authenticated
  USING (public.jrep_teaches(class_id)) WITH CHECK (public.jrep_teaches(class_id));
CREATE POLICY jrep_assignments_delete ON public.jrep_assignments FOR DELETE TO authenticated
  USING (public.jrep_teaches(class_id));

CREATE POLICY jrep_submissions_read ON public.jrep_submissions FOR SELECT TO authenticated
  USING (student_id = (SELECT auth.uid()) OR public.jrep_teaches(class_id));
CREATE POLICY jrep_submissions_insert ON public.jrep_submissions FOR INSERT TO authenticated
  WITH CHECK (
    student_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.jrep_members m WHERE m.class_id = jrep_submissions.class_id AND m.user_id = (SELECT auth.uid()) AND m.role = 'student')
    AND EXISTS (SELECT 1 FROM public.jrep_assignments a WHERE a.id = assignment_id AND a.class_id = jrep_submissions.class_id));
-- A student edits or takes back their own work until it is graded.
CREATE POLICY jrep_submissions_update_own ON public.jrep_submissions FOR UPDATE TO authenticated
  USING (student_id = (SELECT auth.uid()) AND grade IS NULL)
  WITH CHECK (student_id = (SELECT auth.uid()) AND grade IS NULL);
CREATE POLICY jrep_submissions_delete_own ON public.jrep_submissions FOR DELETE TO authenticated
  USING (student_id = (SELECT auth.uid()) AND grade IS NULL);

/* ── the six research tracks, each with its own join code ── */

INSERT INTO public.jrep_classes (id, name, code)
SELECT t.id, t.name, (
  SELECT string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
  FROM generate_series(1, 6) g WHERE g > 0 * length(t.id)  -- correlated, so each class gets its own code
)
FROM (VALUES
  ('life', 'Life Sciences & Health'),
  ('engineering', 'Engineering, Outer Space & Applied Tech'),
  ('physical', 'Physical & Environmental'),
  ('behavioral', 'Behavioral & Social'),
  ('humanities', 'Humanities & Global Studies'),
  ('economics', 'Economics & Innovation')
) AS t (id, name)
ON CONFLICT (id) DO NOTHING;

-- Starts hidden, like Aorta and Lumen: only the owner, and roles with
-- app:jrep, see it until the owner shows it in Owner Controls → Hide apps.
INSERT INTO public.flux_hidden_apps (app_id) VALUES ('jrep') ON CONFLICT DO NOTHING;
