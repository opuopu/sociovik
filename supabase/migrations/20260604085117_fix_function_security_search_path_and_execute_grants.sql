/*
  # Fix Function Security Issues

  1. Search Path Mutable
     - Set `search_path = public` on all affected functions so the path is immutable
     - Prevents search_path injection attacks where a malicious role could override schema resolution
     - Functions with existing search_path config (handle_new_user, handle_user_update) are already fixed but included for completeness

  2. Public/Authenticated Execute on SECURITY DEFINER Functions
     - Revoke EXECUTE from `anon` on all SECURITY DEFINER functions (no anonymous caller should run these)
     - Revoke EXECUTE from `authenticated` on internal-only functions that are only called by:
         * service-role edge functions (scheduler, ai-generate)
         * database triggers (handle_new_user, handle_user_update)
     - Keep EXECUTE for `authenticated` on:
         * check_and_reset_tokens — called from client on login
         * get_admin_stats — called from admin dashboard
         * is_admin — used as security helper by authenticated requests

  3. Functions affected:
     - update_updated_at_column (trigger, not SECURITY DEFINER — only needs search_path)
     - increment_provider_stats (service-role only — revoke both)
     - reset_daily_tokens (scheduler only — revoke both)
     - reset_monthly_tokens (scheduler only — revoke both)
     - is_admin (keep for authenticated, revoke anon)
     - get_due_scheduled_posts (scheduler only — revoke both)
     - check_and_reset_tokens (client-callable — keep for authenticated, revoke anon)
     - get_admin_stats (admin dashboard — keep for authenticated, revoke anon)
     - cleanup_old_queue_entries (scheduler only — revoke both)
     - cleanup_expired_oauth_states (scheduler only — revoke both)
     - handle_new_user (trigger only — revoke both)
     - handle_user_update (trigger only — revoke both)
*/

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. FIX SEARCH PATH — set immutable search_path on all affected functions
-- ─────────────────────────────────────────────────────────────────────────────

ALTER FUNCTION public.update_updated_at_column()
  SET search_path = public;

ALTER FUNCTION public.increment_provider_stats(p_slug text, p_tokens integer, p_latency integer)
  SET search_path = public;

ALTER FUNCTION public.reset_daily_tokens()
  SET search_path = public;

ALTER FUNCTION public.reset_monthly_tokens()
  SET search_path = public;

ALTER FUNCTION public.is_admin()
  SET search_path = public;

ALTER FUNCTION public.get_due_scheduled_posts()
  SET search_path = public;

ALTER FUNCTION public.check_and_reset_tokens(p_user_id uuid)
  SET search_path = public;

ALTER FUNCTION public.get_admin_stats()
  SET search_path = public;

ALTER FUNCTION public.cleanup_old_queue_entries()
  SET search_path = public;

ALTER FUNCTION public.cleanup_expired_oauth_states()
  SET search_path = public;

ALTER FUNCTION public.handle_new_user()
  SET search_path = public;

ALTER FUNCTION public.handle_user_update()
  SET search_path = public;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. REVOKE EXECUTE FROM anon ON ALL SECURITY DEFINER FUNCTIONS
-- ─────────────────────────────────────────────────────────────────────────────

REVOKE EXECUTE ON FUNCTION public.check_and_reset_tokens(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.cleanup_expired_oauth_states() FROM anon;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_queue_entries() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_stats() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_due_scheduled_posts() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_user_update() FROM anon;
REVOKE EXECUTE ON FUNCTION public.increment_provider_stats(text, integer, integer) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;
REVOKE EXECUTE ON FUNCTION public.reset_daily_tokens() FROM anon;
REVOKE EXECUTE ON FUNCTION public.reset_monthly_tokens() FROM anon;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. REVOKE EXECUTE FROM authenticated ON INTERNAL-ONLY FUNCTIONS
--    (these are called exclusively by service-role edge functions or triggers)
-- ─────────────────────────────────────────────────────────────────────────────

REVOKE EXECUTE ON FUNCTION public.cleanup_expired_oauth_states() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_queue_entries() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.get_due_scheduled_posts() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_user_update() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.increment_provider_stats(text, integer, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reset_daily_tokens() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reset_monthly_tokens() FROM authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. ENSURE authenticated RETAINS EXECUTE ON CLIENT-CALLABLE FUNCTIONS
-- ─────────────────────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION public.check_and_reset_tokens(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
