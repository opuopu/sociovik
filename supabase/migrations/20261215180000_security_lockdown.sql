-- Security lockdown (ADR-003). Closes self-service admin, plan, credit and
-- workspace-role changes, and moves provider API keys out of user reach.

-- ── 1. Profiles: users may edit only harmless columns ─────────────────
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.users_profile FROM anon, authenticated;
GRANT INSERT (id, email, full_name, avatar_url) ON public.users_profile TO authenticated;
GRANT UPDATE (full_name, avatar_url, n8n_webhook_url, n8n_api_key, automation_enabled) ON public.users_profile TO authenticated;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.users_profile;
DROP POLICY IF EXISTS "Users can update own profile" ON public.users_profile;
DROP POLICY IF EXISTS up_admin_select ON public.users_profile;
CREATE POLICY up_admin_select ON public.users_profile FOR SELECT TO authenticated USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.admin_set_user_admin(p_user_id uuid, p_is_admin boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  IF p_user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot change your own admin access'; END IF;
  UPDATE users_profile SET is_admin = p_is_admin, updated_at = now() WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
END $$;

-- ── 2. Billing data is written only by the server ─────────────────────
DROP POLICY IF EXISTS "Users can insert own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users can update own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS inv_insert ON public.invoices;
DROP POLICY IF EXISTS inv_update ON public.invoices;
DROP POLICY IF EXISTS tu_insert_own ON public.token_usage;
DROP POLICY IF EXISTS "Users can insert own token usage" ON public.token_usage;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.subscriptions, public.invoices, public.token_usage, public.token_ledger FROM anon, authenticated;

REVOKE ALL ON FUNCTION public.allocate_tokens_on_payment(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deduct_tokens_atomic(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.monthly_token_reset(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.token_rollover(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_rate_limit(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_tokens_on_payment(uuid, text, uuid), public.deduct_tokens_atomic(uuid, integer),
  public.monthly_token_reset(uuid), public.token_rollover(uuid, text),
  public.check_rate_limit(text, text, integer, integer) TO service_role;

-- The old body used "??", which is not valid SQL, so every deduction failed.
CREATE OR REPLACE FUNCTION public.deduct_tokens_atomic(p_user_id uuid, p_token_cost integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_bank integer; v_month integer;
BEGIN
  IF p_token_cost IS NULL OR p_token_cost < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid token cost');
  END IF;
  SELECT token_bank INTO v_bank FROM users_profile WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'User profile not found'); END IF;
  IF COALESCE(v_bank, 0) < p_token_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient tokens', 'token_bank', COALESCE(v_bank, 0), 'required', p_token_cost);
  END IF;
  UPDATE users_profile
  SET token_bank = COALESCE(token_bank, 0) - p_token_cost,
      tokens_used_today = COALESCE(tokens_used_today, 0) + p_token_cost,
      tokens_used_this_month = COALESCE(tokens_used_this_month, 0) + p_token_cost,
      updated_at = now()
  WHERE id = p_user_id
  RETURNING token_bank, tokens_used_this_month INTO v_bank, v_month;
  RETURN jsonb_build_object('success', true, 'token_bank', v_bank, 'tokens_used_this_month', v_month);
END $$;

-- Gives back credits reserved for a generation that failed.
CREATE OR REPLACE FUNCTION public.refund_tokens(p_user_id uuid, p_tokens integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_bank integer;
BEGIN
  IF p_tokens IS NULL OR p_tokens < 0 THEN RETURN jsonb_build_object('success', false, 'error', 'Invalid token amount'); END IF;
  UPDATE users_profile
  SET token_bank = COALESCE(token_bank, 0) + p_tokens,
      tokens_used_today = GREATEST(COALESCE(tokens_used_today, 0) - p_tokens, 0),
      tokens_used_this_month = GREATEST(COALESCE(tokens_used_this_month, 0) - p_tokens, 0),
      updated_at = now()
  WHERE id = p_user_id RETURNING token_bank INTO v_bank;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'User profile not found'); END IF;
  RETURN jsonb_build_object('success', true, 'token_bank', v_bank);
END $$;
REVOKE ALL ON FUNCTION public.refund_tokens(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_tokens(uuid, integer) TO service_role;

-- Callable by users, but only for themselves.
ALTER FUNCTION public.check_and_reset_tokens(uuid) RENAME TO check_and_reset_tokens_internal;
REVOKE ALL ON FUNCTION public.check_and_reset_tokens_internal(uuid) FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.check_and_reset_tokens(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  RETURN public.check_and_reset_tokens_internal(p_user_id);
END $$;
REVOKE ALL ON FUNCTION public.check_and_reset_tokens(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_and_reset_tokens(uuid) TO authenticated, service_role;

-- ── 3. Workspaces and members ─────────────────────────────────────────
-- Columns the app already writes but the table never had.
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS website text,
  ADD COLUMN IF NOT EXISTS industry text,
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb;

-- The old check rejected every role the app uses except admin.
ALTER TABLE public.workspace_members DROP CONSTRAINT IF EXISTS workspace_members_role_check;
UPDATE public.workspace_members
SET role = CASE role WHEN 'owner' THEN 'admin' WHEN 'member' THEN 'content_creator' ELSE 'client' END
WHERE role IN ('owner', 'member', 'viewer');
ALTER TABLE public.workspace_members ALTER COLUMN role SET DEFAULT 'content_creator';
ALTER TABLE public.workspace_members ADD CONSTRAINT workspace_members_role_check
  CHECK (role IN ('admin', 'manager', 'content_creator', 'client'));

INSERT INTO public.workspace_members (workspace_id, user_id, role, status, joined_at)
SELECT w.id, w.owner_id, 'admin', 'active', now() FROM public.workspaces w
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'admin', status = 'active';

CREATE OR REPLACE FUNCTION public.can_manage_workspace(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM workspaces WHERE id = p_workspace_id AND owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = p_workspace_id AND user_id = auth.uid() AND status = 'active' AND role = 'admin')
    OR public.is_admin()
  );
$$;
CREATE OR REPLACE FUNCTION public.is_workspace_owner(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM workspaces WHERE id = p_workspace_id AND owner_id = p_user_id);
$$;
REVOKE ALL ON FUNCTION public.can_manage_workspace(uuid), public.is_workspace_owner(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_workspace(uuid), public.is_workspace_owner(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS insert_own_workspace_members ON public.workspace_members;
DROP POLICY IF EXISTS update_own_workspace_members ON public.workspace_members;
DROP POLICY IF EXISTS delete_own_workspace_members ON public.workspace_members;
DROP POLICY IF EXISTS wm_insert ON public.workspace_members;
DROP POLICY IF EXISTS wm_update ON public.workspace_members;
DROP POLICY IF EXISTS wm_delete ON public.workspace_members;
-- Only an owner can add a row directly (their own). Everyone else joins by invitation.
CREATE POLICY wm_insert ON public.workspace_members FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND role = 'admin' AND public.is_workspace_owner(workspace_id, auth.uid()));
CREATE POLICY wm_update ON public.workspace_members FOR UPDATE TO authenticated
  USING (user_id <> auth.uid() AND public.can_manage_workspace(workspace_id) AND NOT public.is_workspace_owner(workspace_id, user_id))
  WITH CHECK (public.can_manage_workspace(workspace_id));
CREATE POLICY wm_delete ON public.workspace_members FOR DELETE TO authenticated
  USING (NOT public.is_workspace_owner(workspace_id, user_id) AND (user_id = auth.uid() OR public.can_manage_workspace(workspace_id)));
REVOKE UPDATE, TRUNCATE ON public.workspace_members FROM anon, authenticated;
REVOKE INSERT, DELETE ON public.workspace_members FROM anon;
GRANT UPDATE (role, status) ON public.workspace_members TO authenticated;

DROP POLICY IF EXISTS update_own_workspaces ON public.workspaces;
DROP POLICY IF EXISTS workspace_update ON public.workspaces;
CREATE POLICY workspace_update ON public.workspaces FOR UPDATE TO authenticated
  USING (public.can_manage_workspace(id)) WITH CHECK (public.can_manage_workspace(id));
REVOKE INSERT, UPDATE, TRUNCATE ON public.workspaces FROM anon, authenticated;
GRANT INSERT (id, owner_id, name, slug, description, logo_url, website, industry, timezone, country, brand_color, settings, is_default) ON public.workspaces TO authenticated;
GRANT UPDATE (name, slug, description, logo_url, website, industry, timezone, country, brand_color, settings, is_default, updated_at) ON public.workspaces TO authenticated;

-- ── 4. Invitations ────────────────────────────────────────────────────
-- The table exists but was empty and unused. Its old rules let a manager invite
-- an admin and let any reader see the secret token.
DROP POLICY IF EXISTS inv_select ON public.workspace_invitations;
DROP POLICY IF EXISTS inv_insert ON public.workspace_invitations;
DROP POLICY IF EXISTS inv_update ON public.workspace_invitations;
DROP POLICY IF EXISTS inv_delete ON public.workspace_invitations;
ALTER TABLE public.workspace_invitations RENAME COLUMN token TO token_hash;
ALTER TABLE public.workspace_invitations ALTER COLUMN token_hash DROP DEFAULT;
ALTER TABLE public.workspace_invitations
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT workspace_invitations_email_check CHECK (invite_email = lower(btrim(invite_email)) AND invite_email LIKE '%_@_%');
CREATE UNIQUE INDEX IF NOT EXISTS workspace_invitations_open_idx
  ON public.workspace_invitations (workspace_id, invite_email) WHERE status = 'pending';
ALTER TABLE public.workspace_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_invitations FROM anon, authenticated;
GRANT SELECT (id, workspace_id, invite_email, role, status, invited_by, expires_at, accepted_at, created_at), DELETE
  ON public.workspace_invitations TO authenticated;
CREATE POLICY wi_select ON public.workspace_invitations FOR SELECT TO authenticated USING (public.can_manage_workspace(workspace_id));
CREATE POLICY wi_delete ON public.workspace_invitations FOR DELETE TO authenticated USING (public.can_manage_workspace(workspace_id));

-- Returns the secret token once; only its hash is stored.
CREATE OR REPLACE FUNCTION public.create_workspace_invitation(p_workspace_id uuid, p_email text, p_role text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_email text := lower(btrim(p_email)); v_token text; v_id uuid;
BEGIN
  IF NOT public.can_manage_workspace(p_workspace_id) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM workspace_members m JOIN auth.users u ON u.id = m.user_id
             WHERE m.workspace_id = p_workspace_id AND lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'This person is already a member';
  END IF;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  DELETE FROM workspace_invitations WHERE workspace_id = p_workspace_id AND invite_email = v_email AND status = 'pending';
  INSERT INTO workspace_invitations (workspace_id, invite_email, role, token_hash, invited_by)
  VALUES (p_workspace_id, v_email, p_role, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), auth.uid())
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'token', v_token);
END $$;

CREATE OR REPLACE FUNCTION public.accept_workspace_invitation(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_inv workspace_invitations%ROWTYPE; v_email text; v_confirmed timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Log in first' USING ERRCODE = '42501'; END IF;
  SELECT lower(email), email_confirmed_at INTO v_email, v_confirmed FROM auth.users WHERE id = auth.uid();
  SELECT * INTO v_inv FROM workspace_invitations
  WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR v_inv.status <> 'pending' THEN RAISE EXCEPTION 'This invitation is not valid or was already used'; END IF;
  IF v_inv.expires_at < now() THEN RAISE EXCEPTION 'This invitation has expired'; END IF;
  IF v_email IS DISTINCT FROM v_inv.invite_email THEN RAISE EXCEPTION 'This invitation was sent to a different email address'; END IF;
  IF v_confirmed IS NULL THEN RAISE EXCEPTION 'Confirm your email address first'; END IF;
  -- Never changes an existing membership (a suspended member cannot rejoin this way).
  INSERT INTO workspace_members (workspace_id, user_id, role, status, invited_by, invite_email, invited_at, joined_at)
  VALUES (v_inv.workspace_id, auth.uid(), v_inv.role, 'active', v_inv.invited_by, v_inv.invite_email, v_inv.created_at, now())
  ON CONFLICT (workspace_id, user_id) DO NOTHING;
  UPDATE workspace_invitations SET status = 'accepted', accepted_at = now(), accepted_by = auth.uid() WHERE id = v_inv.id;
  RETURN jsonb_build_object('workspace_id', v_inv.workspace_id, 'role', v_inv.role);
END $$;
REVOKE ALL ON FUNCTION public.create_workspace_invitation(uuid, text, text), public.accept_workspace_invitation(text),
  public.admin_set_user_admin(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_workspace_invitation(uuid, text, text), public.accept_workspace_invitation(text),
  public.admin_set_user_admin(uuid, boolean) TO authenticated;

-- ── 5. AI provider keys: write-only for admins, readable by the server ──
CREATE TABLE IF NOT EXISTS public.ai_provider_secrets (
  provider_id uuid PRIMARY KEY REFERENCES public.ai_providers(id) ON DELETE CASCADE,
  api_key text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_provider_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_provider_secrets FROM anon, authenticated;
GRANT ALL ON public.ai_provider_secrets TO service_role;
ALTER TABLE public.ai_providers ADD COLUMN IF NOT EXISTS has_api_key boolean NOT NULL DEFAULT false;
INSERT INTO public.ai_provider_secrets (provider_id, api_key)
SELECT id, api_key FROM public.ai_providers WHERE COALESCE(api_key, '') <> '' ON CONFLICT (provider_id) DO NOTHING;
UPDATE public.ai_providers SET has_api_key = COALESCE(api_key, '') <> '', api_key = NULL;
ALTER TABLE public.ai_providers ADD CONSTRAINT ai_providers_no_plain_key CHECK (api_key IS NULL);

CREATE OR REPLACE FUNCTION public.admin_set_provider_key(p_provider_id uuid, p_api_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_key text := NULLIF(btrim(p_api_key), '');
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  IF v_key IS NULL THEN
    DELETE FROM ai_provider_secrets WHERE provider_id = p_provider_id;
  ELSE
    INSERT INTO ai_provider_secrets (provider_id, api_key) VALUES (p_provider_id, v_key)
    ON CONFLICT (provider_id) DO UPDATE SET api_key = EXCLUDED.api_key, updated_at = now();
  END IF;
  UPDATE ai_providers SET has_api_key = v_key IS NOT NULL WHERE id = p_provider_id;
END $$;
REVOKE ALL ON FUNCTION public.admin_set_provider_key(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_provider_key(uuid, text) TO authenticated;

-- ── 6. Approvals: only approver roles decide; public links need the token ──
CREATE OR REPLACE FUNCTION public.enforce_approver_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- server, or a share link checked by respond_shared_approval
  IF NEW.status IN ('approved', 'rejected', 'changes_requested', 'needs_changes')
     AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status)
     AND NOT public.can_manage_workspace(NEW.workspace_id)
     AND COALESCE(public.get_workspace_role(NEW.workspace_id), '') NOT IN ('admin', 'manager', 'client') THEN
    RAISE EXCEPTION 'Your role cannot approve or reject content' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enforce_approver_role_trg ON public.approval_workflows;
CREATE TRIGGER enforce_approver_role_trg BEFORE INSERT OR UPDATE ON public.approval_workflows
  FOR EACH ROW EXECUTE FUNCTION public.enforce_approver_role();
DROP TRIGGER IF EXISTS enforce_approver_role_trg ON public.collab_approvals;
CREATE TRIGGER enforce_approver_role_trg BEFORE INSERT OR UPDATE ON public.collab_approvals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_approver_role();

DROP POLICY IF EXISTS ca_public_sel ON public.collab_approvals;
DROP POLICY IF EXISTS ca_public_upd ON public.collab_approvals;
CREATE OR REPLACE FUNCTION public.get_shared_approval(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('entity_type', entity_type, 'entity_title', entity_title, 'status', status, 'notes', notes,
    'reviewer_notes', reviewer_notes, 'due_date', due_date, 'created_at', created_at)
  FROM collab_approvals WHERE length(p_token) >= 16 AND share_token = p_token;
$$;
CREATE OR REPLACE FUNCTION public.respond_shared_approval(p_token text, p_status text, p_notes text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('approved', 'rejected', 'changes_requested') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  UPDATE collab_approvals SET status = p_status, reviewer_notes = left(p_notes, 2000), updated_at = now()
  WHERE length(p_token) >= 16 AND share_token = p_token AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'This link is not valid or was already answered'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.get_shared_approval(text), public.respond_shared_approval(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_approval(text), public.respond_shared_approval(text, text, text) TO anon, authenticated;
