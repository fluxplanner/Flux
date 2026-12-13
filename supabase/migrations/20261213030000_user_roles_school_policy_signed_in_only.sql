-- roles_select_educators_same_school applied to every role, anon included,
-- but calls flux_my_school(), which anon may not execute. So any signed-out
-- read of user_roles failed with 42501 "permission denied for function
-- flux_my_school" instead of returning no rows. A signed-out visitor has no
-- school, and every other user_roles policy is already authenticated-only.
ALTER POLICY roles_select_educators_same_school ON public.user_roles TO authenticated;
