-- Invite links that come with perks, like a Discord invite.
--
-- An invite code can now carry roles (flux_roles: "Project Lumen" gives
-- app:lumen) and an account type (teacher, counselor, ...). Whoever creates an
-- account from the link gets them the moment the account exists, with no
-- approval step: the owner already chose who the link is for.
--
-- How it fits together:
--   * BEFORE INSERT on auth.users (flux_enforce_signup_policy): a valid code
--     typed or carried in by the link is counted in every sign-up mode, not
--     only "invite", and copied into app_metadata.flux_invite. A person cannot
--     write app_metadata themselves, so the AFTER trigger can trust it.
--     In "invite" mode a missing or bad code still refuses the sign-up; in
--     "open" mode a bad code is ignored and the account is made without perks.
--   * AFTER INSERT on auth.users (flux_apply_invite_perks): adds the roles,
--     sets the account type in user_roles, and records who used the code.
--   * flux_invite_preview(code): what a link gives, shown on the sign-up form
--     before the account is made. Callable signed out; reveals no owner notes.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS flux_apply_invite_perks ON auth.users;
--   DROP FUNCTION IF EXISTS public.flux_apply_invite_perks();
--   DROP FUNCTION IF EXISTS public.flux_invite_preview(text);
--   DROP FUNCTION IF EXISTS public.flux_owner_invite_uses();
--   DROP FUNCTION IF EXISTS public.flux_owner_create_invite(text, integer, integer, uuid[], text);
--   DROP TABLE IF EXISTS public.flux_invite_redemptions;
--   ALTER TABLE public.flux_invite_codes DROP COLUMN IF EXISTS role_ids, DROP COLUMN IF EXISTS account_role;
--   then re-run the flux_enforce_signup_policy and flux_owner_create_invite
--   definitions from 20261108003756_owner_controls_more.sql.

ALTER TABLE public.flux_invite_codes
  ADD COLUMN IF NOT EXISTS role_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS account_role text;

ALTER TABLE public.flux_invite_codes DROP CONSTRAINT IF EXISTS flux_invite_codes_account_role;
ALTER TABLE public.flux_invite_codes ADD CONSTRAINT flux_invite_codes_account_role
  CHECK (account_role IS NULL OR account_role IN ('teacher', 'counselor', 'staff', 'admin', 'parent'));

CREATE TABLE IF NOT EXISTS public.flux_invite_redemptions (
  code text NOT NULL REFERENCES public.flux_invite_codes(code) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, user_id)
);
ALTER TABLE public.flux_invite_redemptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flux_invite_redemptions_owner ON public.flux_invite_redemptions;
CREATE POLICY flux_invite_redemptions_owner ON public.flux_invite_redemptions
  FOR SELECT USING (public.flux_is_platform_admin());
REVOKE ALL ON public.flux_invite_redemptions FROM anon;

------------------------------------------------------------------------------
-- Sign-up gate: count a valid code in every mode and hand it to the AFTER
-- trigger through app_metadata.
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.flux_enforce_signup_policy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_mode text := 'open';
  v_code text;
  v_hit text;
BEGIN
  BEGIN
    SELECT coalesce(s.value->>'mode', 'open') INTO v_mode
      FROM public.platform_settings s WHERE s.key = 'signup_policy';
  EXCEPTION WHEN others THEN
    v_mode := 'open';
  END;
  v_mode := coalesce(v_mode, 'open');

  -- Accounts the owner makes skip the gate and never carry an invite.
  IF coalesce(NEW.raw_app_meta_data->>'flux_owner_created', '') = 'true' THEN
    RETURN NEW;
  END IF;
  IF v_mode = 'closed' THEN
    RAISE EXCEPTION 'flux_signup_closed' USING ERRCODE = 'P0001';
  END IF;

  v_code := upper(trim(coalesce(NEW.raw_user_meta_data->>'invite_code', '')));
  IF v_code <> '' THEN
    UPDATE public.flux_invite_codes c SET uses = c.uses + 1
      WHERE c.code = v_code AND c.active
        AND (c.expires_at IS NULL OR c.expires_at > now())
        AND (c.max_uses IS NULL OR c.uses < c.max_uses)
      RETURNING c.code INTO v_hit;
  END IF;

  IF v_hit IS NULL AND v_mode = 'invite' THEN
    RAISE EXCEPTION 'flux_invite_required' USING ERRCODE = 'P0001';
  END IF;

  -- Only this trigger writes flux_invite: whatever arrived in app_metadata is
  -- not trusted (GoTrue does not take it from sign-up, but clear it anyway).
  NEW.raw_app_meta_data := coalesce(NEW.raw_app_meta_data, '{}'::jsonb) - 'flux_invite';
  IF v_hit IS NOT NULL THEN
    NEW.raw_app_meta_data := NEW.raw_app_meta_data || jsonb_build_object('flux_invite', v_hit);
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.flux_enforce_signup_policy() FROM PUBLIC, anon, authenticated;

------------------------------------------------------------------------------
-- After the account exists: roles, account type, and the record of who used
-- the code. Never fails the sign-up: a perk that cannot be given is skipped.
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.flux_apply_invite_perks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_code text := NEW.raw_app_meta_data->>'flux_invite';
  v_inv public.flux_invite_codes%ROWTYPE;
  v_name text;
BEGIN
  IF v_code IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_inv FROM public.flux_invite_codes WHERE code = v_code;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  BEGIN
    INSERT INTO public.flux_invite_redemptions (code, user_id) VALUES (v_code, NEW.id)
      ON CONFLICT DO NOTHING;

    -- Roles that still exist; a deleted role is simply skipped.
    INSERT INTO public.flux_role_members (role_id, user_id)
      SELECT r.id, NEW.id FROM public.flux_roles r WHERE r.id = ANY (v_inv.role_ids)
      ON CONFLICT DO NOTHING;

    -- The account type. Written here, as the database itself, so the
    -- browser-side guard on user_roles (flux_guard_user_role) does not apply;
    -- the row existing also means the app never asks "student or staff?".
    IF v_inv.account_role IS NOT NULL THEN
      v_name := nullif(btrim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), '');
      INSERT INTO public.user_roles (user_id, role, display_name)
        VALUES (NEW.id, v_inv.account_role, v_name)
        ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, updated_at = now();
    END IF;
  EXCEPTION WHEN others THEN
    -- The account must still be made; the owner can add the perks by hand.
    RAISE WARNING 'flux_apply_invite_perks(%): %', v_code, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.flux_apply_invite_perks() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS flux_apply_invite_perks ON auth.users;
CREATE TRIGGER flux_apply_invite_perks AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.flux_apply_invite_perks();

------------------------------------------------------------------------------
-- What a link gives, for the sign-up form. Signed out is fine: it says only
-- whether the code works, the role names, and the account type.
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.flux_invite_preview(p_code text)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT coalesce((
    SELECT jsonb_build_object(
      'valid', true,
      'account_role', c.account_role,
      'roles', coalesce((SELECT jsonb_agg(jsonb_build_object('name', r.name, 'color', r.color) ORDER BY r.name)
                          FROM public.flux_roles r WHERE r.id = ANY (c.role_ids)), '[]'::jsonb))
    FROM public.flux_invite_codes c
    WHERE c.code = upper(btrim(coalesce(p_code, ''))) AND c.active
      AND (c.expires_at IS NULL OR c.expires_at > now())
      AND (c.max_uses IS NULL OR c.uses < c.max_uses)
  ), jsonb_build_object('valid', false));
$function$;
REVOKE ALL ON FUNCTION public.flux_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.flux_invite_preview(text) TO anon, authenticated;

------------------------------------------------------------------------------
-- Owner: make a code with perks, and see who used each code.
------------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.flux_owner_create_invite(text, integer, integer);
CREATE OR REPLACE FUNCTION public.flux_owner_create_invite(
  p_note text DEFAULT NULL, p_max_uses integer DEFAULT NULL, p_days integer DEFAULT NULL,
  p_role_ids uuid[] DEFAULT '{}', p_account_role text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  -- No 0/O or 1/I/L: these get read aloud and copied off a board.
  v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text := '';
  v_bytes bytea := gen_random_bytes(8);
  v_roles uuid[];
  i integer;
BEGIN
  IF NOT public.flux_is_platform_admin() THEN
    RAISE EXCEPTION 'owner only' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(array_agg(r.id), '{}') INTO v_roles
    FROM public.flux_roles r WHERE r.id = ANY (coalesce(p_role_ids, '{}'));
  IF coalesce(array_length(p_role_ids, 1), 0) <> coalesce(array_length(v_roles, 1), 0) THEN
    RAISE EXCEPTION 'unknown role' USING ERRCODE = '22023';
  END IF;
  FOR i IN 0..7 LOOP
    v_code := v_code || substr(v_alpha, (get_byte(v_bytes, i) % length(v_alpha)) + 1, 1);
  END LOOP;
  INSERT INTO public.flux_invite_codes (code, note, max_uses, expires_at, created_by, role_ids, account_role)
  VALUES (v_code, left(p_note, 200), CASE WHEN p_max_uses > 0 THEN p_max_uses END,
          CASE WHEN p_days > 0 THEN now() + make_interval(days => p_days) END, auth.uid(),
          v_roles, nullif(p_account_role, ''));
  RETURN v_code;
END;
$function$;
REVOKE ALL ON FUNCTION public.flux_owner_create_invite(text, integer, integer, uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.flux_owner_create_invite(text, integer, integer, uuid[], text) TO authenticated;

-- Who joined with each code: their username (the part of the sign-in address
-- before @) and display name.
CREATE OR REPLACE FUNCTION public.flux_owner_invite_uses()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.flux_is_platform_admin() THEN
    RAISE EXCEPTION 'owner only' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'code', x.code, 'user_id', x.user_id, 'at', x.redeemed_at,
      'username', split_part(u.email, '@', 1), 'name', ur.display_name) ORDER BY x.redeemed_at DESC)
    FROM public.flux_invite_redemptions x
    JOIN auth.users u ON u.id = x.user_id
    LEFT JOIN public.user_roles ur ON ur.user_id = x.user_id), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.flux_owner_invite_uses() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.flux_owner_invite_uses() TO authenticated;
