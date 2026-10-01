/*
  # Revoke PUBLIC execute grants on SECURITY DEFINER functions

  PostgreSQL grants EXECUTE to PUBLIC by default for all functions. Revoking from
  individual roles (anon, authenticated) is ineffective while the PUBLIC grant exists,
  since those roles inherit from PUBLIC. The fix is to:
    1. REVOKE EXECUTE FROM PUBLIC on each function
    2. GRANT EXECUTE back only to the roles that legitimately need it

  Functions callable from authenticated client (keep for authenticated only):
    - check_and_reset_tokens  — called from auth-context.tsx on login
    - get_admin_stats         — called from admin dashboard
    - is_admin                — security helper for authenticated requests

  All other SECURITY DEFINER functions are internal-only (called by service-role
  edge functions or database triggers) and should have no public execute grant.
*/

-- ── Functions: internal only — revoke from PUBLIC entirely ───────────────────

REVOKE EXECUTE ON FUNCTION public.cleanup_expired_oauth_states() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_queue_entries() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_due_scheduled_posts() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.handle_user_update() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.increment_provider_stats(text, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reset_daily_tokens() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reset_monthly_tokens() FROM PUBLIC;

-- ── Functions: authenticated-only — revoke PUBLIC, grant authenticated ────────

REVOKE EXECUTE ON FUNCTION public.check_and_reset_tokens(uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.check_and_reset_tokens(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_admin_stats() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.get_admin_stats() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- ── update_updated_at_column: trigger function — no RPC access needed ─────────
-- (not SECURITY DEFINER, but tighten anyway)
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC;
