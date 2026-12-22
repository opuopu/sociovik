-- ADR-029: two-factor sign in required per workspace, and the plan's social account limit.
-- Additive: one new column (default off), new functions, triggers and restrictive policies.
-- Nothing changes for a workspace until an owner or admin turns the setting on.
SET LOCAL lock_timeout = '5s';

-- ── 1. The setting ───────────────────────────────────────────────────
ALTER TABLE public.workspaces ADD COLUMN IF NOT EXISTS require_mfa boolean NOT NULL DEFAULT false;

-- True when the current request may touch data of this workspace.
-- No workspace (private data), the server (no signed-in user), a session that passed the
-- code step (aal2), or a workspace that does not ask for two-factor: allowed.
CREATE OR REPLACE FUNCTION public.workspace_mfa_ok(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p_workspace_id IS NULL
    OR auth.uid() IS NULL
    OR COALESCE(auth.jwt()->>'aal', '') = 'aal2'
    OR NOT COALESCE((SELECT w.require_mfa FROM workspaces w WHERE w.id = p_workspace_id), false);
$$;
REVOKE ALL ON FUNCTION public.workspace_mfa_ok(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_mfa_ok(uuid) TO authenticated, service_role;

-- Only owner and admins change the setting, and only from a session that passed the code step.
-- That also means the person turning it on has two-factor, so they cannot lock themselves out.
CREATE OR REPLACE FUNCTION public.guard_workspace_require_mfa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.require_mfa IS NOT DISTINCT FROM OLD.require_mfa OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF COALESCE(public.workspace_role(NEW.id, auth.uid()), '') NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(auth.jwt()->>'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'Turn on two-factor for your own sign in first' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guard_workspace_require_mfa_trg BEFORE UPDATE OF require_mfa ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.guard_workspace_require_mfa();

CREATE OR REPLACE FUNCTION public.set_workspace_require_mfa(p_workspace_id uuid, p_on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_done boolean;
BEGIN
  IF auth.uid() IS NULL OR p_on IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF COALESCE(public.workspace_role(p_workspace_id, auth.uid()), '') NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  -- The update trigger checks the code step.
  UPDATE workspaces SET require_mfa = p_on, updated_at = now() WHERE id = p_workspace_id RETURNING require_mfa INTO v_done;
  RETURN v_done;
END $$;
REVOKE ALL ON FUNCTION public.set_workspace_require_mfa(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_workspace_require_mfa(uuid, boolean) TO authenticated;

-- ── 2. Writes: every path, also SECURITY DEFINER functions ───────────
-- Triggers run inside the RPCs too (approval, publish now, member roles, invitations,
-- assignments, inbox), so those are blocked without changing each function.
CREATE OR REPLACE FUNCTION public.enforce_workspace_mfa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_new uuid; v_old uuid; v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_new := NEW.workspace_id; END IF;
  IF TG_OP <> 'INSERT' THEN v_old := OLD.workspace_id; END IF;
  -- Joining (accepting an invitation, with its assignments) and leaving always work:
  -- the new member is asked for two-factor before they can use anything.
  IF TG_TABLE_NAME IN ('workspace_members', 'member_account_access', 'member_group_access') THEN
    IF TG_OP = 'INSERT' AND NEW.user_id = v_me THEN RETURN NEW; END IF;
    IF TG_OP = 'DELETE' AND OLD.user_id = v_me THEN RETURN OLD; END IF;
    IF TG_TABLE_NAME = 'workspace_members' AND TG_OP = 'UPDATE' THEN
      IF OLD.user_id = v_me AND NEW.user_id = v_me
         AND OLD.role IS NOT DISTINCT FROM NEW.role AND OLD.permissions IS NOT DISTINCT FROM NEW.permissions THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'workspace_invitations' AND TG_OP = 'UPDATE' THEN
    IF NEW.accepted_by = v_me AND OLD.accepted_by IS NULL THEN RETURN NEW; END IF;
  END IF;
  IF NOT (public.workspace_mfa_ok(v_new) AND public.workspace_mfa_ok(v_old)) THEN
    RAISE EXCEPTION 'Two-factor sign in is required in this workspace' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['publishing_posts', 'workspace_members', 'workspace_invitations', 'member_account_access',
    'member_group_access', 'inbox_conversations', 'inbox_messages', 'social_accounts', 'account_groups'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER enforce_workspace_mfa_trg BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.enforce_workspace_mfa()', t);
  END LOOP;
END $$;

-- ── 3. Reads through the API: restrictive policies ───────────────────
-- workspace_members, workspaces and workspace_invitations stay readable, so the app still
-- knows the person is a member and can send them to set up two-factor.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['publishing_posts', 'social_accounts', 'account_groups', 'inbox_conversations', 'inbox_messages',
    'inbox_labels', 'inbox_saved_replies', 'inbox_views', 'media_library', 'post_comments', 'calendar_notes'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS workspace_mfa_required ON public.%I', t);
    EXECUTE format('CREATE POLICY workspace_mfa_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT auth.jwt()->>''aal'') = ''aal2'' OR public.workspace_mfa_ok(workspace_id))
      WITH CHECK ((SELECT auth.jwt()->>''aal'') = ''aal2'' OR public.workspace_mfa_ok(workspace_id))', t);
  END LOOP;
END $$;

-- ── 4. Plan limit on social accounts ─────────────────────────────────
-- The payer is the workspace owner, or the person themself for a private account.
-- Counted: accounts in every workspace the payer owns, plus the payer's private ones.
-- NULL allowed = unlimited. A locked payer may not add accounts (allowed 0, locked true).
CREATE OR REPLACE FUNCTION public.social_account_limit(p_user_id uuid, p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_payer uuid; v_state jsonb; v_plan text; v_allowed integer; v_used integer; v_admin boolean;
BEGIN
  v_payer := COALESCE((SELECT owner_id FROM workspaces WHERE id = p_workspace_id), p_user_id);
  SELECT COALESCE(is_admin, false) INTO v_admin FROM users_profile WHERE id = v_payer;
  SELECT count(*)::integer INTO v_used FROM social_accounts a
  WHERE (a.workspace_id IS NULL AND a.user_id = v_payer)
     OR a.workspace_id IN (SELECT w.id FROM workspaces w WHERE w.owner_id = v_payer);
  IF COALESCE(v_admin, false) THEN
    RETURN jsonb_build_object('allowed', NULL, 'used', v_used, 'plan', NULL, 'locked', false, 'is_payer', v_payer = p_user_id);
  END IF;
  v_state := public.own_plan_state(v_payer);
  v_plan := v_state->>'plan';
  IF v_state->>'state' = 'locked' OR v_plan IS NULL THEN
    RETURN jsonb_build_object('allowed', 0, 'used', v_used, 'plan', NULL, 'locked', true, 'is_payer', v_payer = p_user_id);
  END IF;
  SELECT l.social_accounts INTO v_allowed FROM plan_limits l WHERE l.plan_key = v_plan;
  IF NOT FOUND THEN v_allowed := 0; END IF;
  RETURN jsonb_build_object('allowed', v_allowed, 'used', v_used, 'plan', v_plan, 'locked', false, 'is_payer', v_payer = p_user_id);
END $$;
REVOKE ALL ON FUNCTION public.social_account_limit(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_account_limit(uuid, uuid) TO service_role;

-- The caller's own view, for the accounts page.
CREATE OR REPLACE FUNCTION public.my_social_account_limit(p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_workspace_id IS NOT NULL AND public.workspace_role(p_workspace_id, auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN public.social_account_limit(auth.uid(), p_workspace_id) - 'is_payer';
END $$;
REVOKE ALL ON FUNCTION public.my_social_account_limit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_social_account_limit(uuid) TO authenticated;

-- Backstop for every insert path, and for sharing a private account into a workspace.
-- Accounts that are already over the limit are never touched.
CREATE OR REPLACE FUNCTION public.enforce_social_account_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_payer uuid; v_limit jsonb;
BEGIN
  v_payer := COALESCE((SELECT owner_id FROM workspaces WHERE id = NEW.workspace_id), NEW.user_id);
  -- Sharing into a workspace of the same payer adds nothing to the count.
  IF TG_OP = 'UPDATE' AND v_payer = OLD.user_id THEN RETURN NEW; END IF;
  -- One connection at a time per payer, so two parallel connections cannot both pass.
  PERFORM pg_advisory_xact_lock(hashtext('social_account_limit:' || v_payer::text));
  v_limit := public.social_account_limit(NEW.user_id, NEW.workspace_id);
  IF (v_limit->>'locked')::boolean THEN
    RAISE EXCEPTION 'Choose a plan to connect more accounts' USING ERRCODE = 'P0001', HINT = 'account_limit';
  END IF;
  IF v_limit->'allowed' <> 'null'::jsonb AND (v_limit->>'used')::integer >= (v_limit->>'allowed')::integer THEN
    RAISE EXCEPTION 'Your plan allows % accounts', v_limit->>'allowed' USING ERRCODE = 'P0001', HINT = 'account_limit';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER limit_social_account_ins BEFORE INSERT ON public.social_accounts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_social_account_limit();
CREATE OR REPLACE TRIGGER limit_social_account_share BEFORE UPDATE OF workspace_id ON public.social_accounts
  FOR EACH ROW WHEN (OLD.workspace_id IS NULL AND NEW.workspace_id IS NOT NULL)
  EXECUTE FUNCTION public.enforce_social_account_limit();

-- Trigger functions are not called directly.
REVOKE ALL ON FUNCTION public.guard_workspace_require_mfa() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_workspace_mfa() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_social_account_limit() FROM PUBLIC, anon, authenticated;
