/*
  # Roles, shared accounts and post approval (ADR-007)

  - social_accounts.workspace_id NULL = private, set = shared with that workspace.
  - Each rule lives in one internal function: workspace_role, has_workspace_permission, usable_shared_accounts,
    reachable_groups, can_use_account, needs_post_approval, post_target_refusal, can_review_post.
  - Functions that answer questions about other users can be called only by the server.
  - Guard triggers run only for direct API writes (role authenticated or anon). Functions of this file and the
    server check the rules themselves, and post_publish_refusal checks again just before sending.

  Idempotent. No existing row is changed.
*/

-- ============================================================
-- COLUMNS AND TABLES
-- ============================================================
ALTER TABLE public.workspace_members ADD COLUMN IF NOT EXISTS permissions text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.workspace_invitations
  ADD COLUMN IF NOT EXISTS permissions text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS account_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS group_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS last_connected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_connected_at timestamptz;
ALTER TABLE public.publishing_posts
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS approval_note text,
  ADD COLUMN IF NOT EXISTS approval_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE public.workspace_members DROP CONSTRAINT IF EXISTS workspace_members_permissions_check;
ALTER TABLE public.workspace_members ADD CONSTRAINT workspace_members_permissions_check CHECK (
  permissions <@ ARRAY['publish', 'analytics', 'inbox', 'connect_accounts', 'library', 'approve_posts', 'auto_approve']);
ALTER TABLE public.workspace_invitations DROP CONSTRAINT IF EXISTS workspace_invitations_permissions_check;
ALTER TABLE public.workspace_invitations ADD CONSTRAINT workspace_invitations_permissions_check CHECK (
  permissions <@ ARRAY['publish', 'analytics', 'inbox', 'connect_accounts', 'library', 'approve_posts', 'auto_approve']);
ALTER TABLE public.publishing_posts DROP CONSTRAINT IF EXISTS publishing_posts_approval_status_check;
ALTER TABLE public.publishing_posts ADD CONSTRAINT publishing_posts_approval_status_check CHECK (
  approval_status IN ('none', 'pending', 'approved', 'rejected'));

GRANT SELECT (permissions, account_ids, group_ids) ON public.workspace_invitations TO authenticated;

CREATE INDEX IF NOT EXISTS publishing_posts_waiting_idx
  ON public.publishing_posts (workspace_id, approval_requested_at) WHERE approval_status IN ('pending', 'rejected');

-- One row per network account: in a workspace, and among the private accounts of one person.
CREATE UNIQUE INDEX IF NOT EXISTS social_accounts_workspace_external_key
  ON public.social_accounts (workspace_id, platform, external_id) WHERE workspace_id IS NOT NULL AND external_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS social_accounts_private_external_key
  ON public.social_accounts (user_id, platform, external_id) WHERE workspace_id IS NULL AND external_id <> '';

-- Leaving the workspace deletes the assignments, so a member who comes back starts without access.
CREATE TABLE IF NOT EXISTS public.member_account_access (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id, account_id),
  FOREIGN KEY (workspace_id, user_id) REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS member_account_access_account_idx ON public.member_account_access (account_id);

CREATE TABLE IF NOT EXISTS public.member_group_access (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  group_id uuid NOT NULL REFERENCES public.account_groups(id) ON DELETE CASCADE,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id, group_id),
  FOREIGN KEY (workspace_id, user_id) REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS member_group_access_group_idx ON public.member_group_access (group_id);

ALTER TABLE public.member_account_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_group_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_account_access, public.member_group_access FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.member_account_access, public.member_group_access TO service_role;

-- An admin can add a teammate's account now, so deleting that admin must not empty the group.
ALTER TABLE public.account_group_members ALTER COLUMN added_by DROP NOT NULL;
ALTER TABLE public.account_group_members DROP CONSTRAINT IF EXISTS account_group_members_added_by_fkey;
ALTER TABLE public.account_group_members ADD CONSTRAINT account_group_members_added_by_fkey
  FOREIGN KEY (added_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- ============================================================
-- RULES
-- ============================================================
-- 'owner', the role of an active member, or NULL.
CREATE OR REPLACE FUNCTION public.workspace_role(p_workspace_id uuid, p_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM workspaces w WHERE w.id = p_workspace_id AND w.owner_id = p_user_id) THEN 'owner'
    ELSE (SELECT m.role FROM workspace_members m
          WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id AND m.status = 'active')
  END;
$$;

-- The options an admin can tick for a role.
CREATE OR REPLACE FUNCTION public.role_permission_options(p_role text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE p_role
    WHEN 'manager' THEN ARRAY['analytics', 'inbox', 'library']
    WHEN 'content_creator' THEN ARRAY['analytics', 'inbox', 'library', 'auto_approve']
    WHEN 'client' THEN ARRAY['publish', 'analytics', 'inbox', 'connect_accounts', 'library', 'approve_posts', 'auto_approve']
    ELSE '{}'::text[]
  END;
$$;

-- What the role always has, plus the ticked options. A NULL permission asks only for an active member.
CREATE OR REPLACE FUNCTION public.has_workspace_permission(p_workspace_id uuid, p_user_id uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((
    SELECT p_permission IS NULL
      OR r.role IN ('owner', 'admin')
      OR (r.role = 'manager' AND p_permission IN ('publish', 'connect_accounts', 'approve_posts', 'auto_approve'))
      OR (r.role = 'content_creator' AND p_permission = 'publish')
      OR p_permission = ANY (m.permissions)
    FROM (SELECT public.workspace_role(p_workspace_id, p_user_id) AS role) r
    LEFT JOIN workspace_members m ON m.workspace_id = p_workspace_id AND m.user_id = p_user_id
    WHERE r.role IS NOT NULL
  ), false);
$$;

-- Shared accounts of the workspace that the user can use. With p_account_id only that one.
CREATE OR REPLACE FUNCTION public.usable_shared_accounts(p_workspace_id uuid, p_user_id uuid, p_account_id uuid)
RETURNS TABLE (account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_role text := public.workspace_role(p_workspace_id, p_user_id);
BEGIN
  IF v_role IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT a.id FROM social_accounts a
  WHERE a.workspace_id = p_workspace_id
    AND (p_account_id IS NULL OR a.id = p_account_id)
    AND (v_role IN ('owner', 'admin')
      OR a.user_id = p_user_id
      OR a.id IN (SELECT x.account_id FROM member_account_access x
                  WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id)
      OR a.id IN (SELECT gm.account_id FROM member_group_access x
                  JOIN account_groups g ON g.id = x.group_id AND g.workspace_id = p_workspace_id
                  JOIN account_group_members gm ON gm.group_id = g.id
                  WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id));
END;
$$;

-- The accounts a member sees in a workspace: the usable shared ones and the own private ones.
CREATE OR REPLACE FUNCTION public.visible_accounts(p_workspace_id uuid, p_user_id uuid)
RETURNS TABLE (account_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.account_id FROM public.usable_shared_accounts(p_workspace_id, p_user_id, NULL) s
  UNION ALL
  SELECT a.id FROM social_accounts a WHERE a.workspace_id IS NULL AND a.user_id = p_user_id;
$$;

-- 'manager', 'staff', or NULL for everybody else.
CREATE OR REPLACE FUNCTION public.account_group_role(p_workspace_id uuid, p_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN r.role IN ('owner', 'admin', 'manager') THEN 'manager' WHEN r.role = 'content_creator' THEN 'staff' END
  FROM (SELECT public.workspace_role(p_workspace_id, p_user_id) AS role) r;
$$;

-- Owner and admins: every group. Other staff: groups they made, are assigned to, or that hold an account they can use.
CREATE OR REPLACE FUNCTION public.reachable_groups(p_workspace_id uuid, p_user_id uuid)
RETURNS TABLE (group_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_all boolean := coalesce(public.workspace_role(p_workspace_id, p_user_id) IN ('owner', 'admin'), false);
BEGIN
  IF public.account_group_role(p_workspace_id, p_user_id) IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT g.id FROM account_groups g
  WHERE g.workspace_id = p_workspace_id
    AND (v_all
      OR g.created_by = p_user_id
      OR g.id IN (SELECT x.group_id FROM member_group_access x WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id)
      OR g.id IN (SELECT gm.group_id FROM public.usable_shared_accounts(p_workspace_id, p_user_id, NULL) u
                  JOIN account_group_members gm ON gm.account_id = u.account_id));
END;
$$;

-- The accounts a member may disconnect and remove: the own ones, and every shared one for owner and admins.
-- With p_account_id only that one.
CREATE OR REPLACE FUNCTION public.managed_accounts(p_workspace_id uuid, p_user_id uuid, p_account_id uuid)
RETURNS TABLE (account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_role text := public.workspace_role(p_workspace_id, p_user_id);
BEGIN
  RETURN QUERY
  SELECT a.id FROM social_accounts a
  WHERE (p_account_id IS NULL OR a.id = p_account_id)
    AND ((a.workspace_id IS NULL AND a.user_id = p_user_id)
      OR (a.workspace_id = p_workspace_id AND v_role IS NOT NULL AND (a.user_id = p_user_id OR v_role IN ('owner', 'admin'))));
END;
$$;

-- p_action: 'view', 'post', 'connect' or 'manage' (disconnect and remove).
CREATE OR REPLACE FUNCTION public.can_use_account(p_user_id uuid, p_account_id uuid, p_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(p_action IN ('view', 'post', 'connect', 'manage') AND (
    SELECT CASE
      WHEN p_action = 'manage' THEN EXISTS (SELECT 1 FROM public.managed_accounts(a.workspace_id, p_user_id, a.id))
      WHEN a.workspace_id IS NULL THEN a.user_id = p_user_id
      ELSE public.has_workspace_permission(a.workspace_id, p_user_id,
             CASE p_action WHEN 'post' THEN 'publish' WHEN 'connect' THEN 'connect_accounts' END)
           AND EXISTS (SELECT 1 FROM public.usable_shared_accounts(a.workspace_id, p_user_id, a.id))
    END
    FROM social_accounts a WHERE a.id = p_account_id), false);
$$;

CREATE OR REPLACE FUNCTION public.can_connect_accounts(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_workspace_permission(p_workspace_id, p_user_id, 'connect_accounts');
$$;

-- Somebody who is not a member needs approval too.
CREATE OR REPLACE FUNCTION public.needs_post_approval(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p_workspace_id IS NOT NULL AND NOT public.has_workspace_permission(p_workspace_id, p_user_id, 'auto_approve');
$$;

-- Why this author cannot have a post in this workspace for this account. NULL = allowed. A post may have no account yet.
CREATE OR REPLACE FUNCTION public.post_target_refusal(p_user_id uuid, p_workspace_id uuid, p_account_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN p_workspace_id IS NOT NULL AND public.workspace_role(p_workspace_id, p_user_id) IS NULL THEN 'Not allowed'
    WHEN p_account_id IS NULL THEN NULL
    WHEN NOT public.can_use_account(p_user_id, p_account_id, 'post') THEN 'You cannot post to this account'
    WHEN EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = p_account_id
                 AND a.workspace_id IS NOT NULL AND a.workspace_id IS DISTINCT FROM p_workspace_id)
      THEN 'You cannot post to this account'
  END;
$$;

-- The final gate, asked just before the network is called. NULL = may be published.
CREATE OR REPLACE FUNCTION public.post_publish_refusal(p_post_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_post record; v_refusal text;
BEGIN
  SELECT p.user_id, p.workspace_id, p.social_account_id, p.approval_status INTO v_post
  FROM publishing_posts p WHERE p.id = p_post_id;
  IF NOT FOUND THEN RETURN 'Post not found'; END IF;
  IF v_post.social_account_id IS NULL THEN RETURN 'You cannot post to this account'; END IF;
  v_refusal := public.post_target_refusal(v_post.user_id, v_post.workspace_id, v_post.social_account_id);
  IF v_refusal IS NOT NULL THEN RETURN v_refusal; END IF;
  IF v_post.approval_status <> 'approved' AND public.needs_post_approval(v_post.workspace_id, v_post.user_id) THEN
    RETURN 'This post needs approval first';
  END IF;
  RETURN NULL;
END;
$$;

-- Owner and admins review every post of the workspace. Others: not their own, and only on accounts they can use.
CREATE OR REPLACE FUNCTION public.can_review_post(p_user_id uuid, p_workspace_id uuid, p_author_id uuid, p_account_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.workspace_role(p_workspace_id, p_user_id) IN ('owner', 'admin'), false)
    OR (p_author_id <> p_user_id
        AND public.has_workspace_permission(p_workspace_id, p_user_id, 'approve_posts')
        AND public.can_use_account(p_user_id, p_account_id, 'view'));
$$;

-- The caller's own workspaces, for access rules. NULL = every workspace the caller is active in.
CREATE OR REPLACE FUNCTION public.my_workspaces(p_permission text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT w.id FROM workspaces w WHERE w.owner_id = auth.uid()
  UNION
  SELECT m.workspace_id FROM workspace_members m
  WHERE m.user_id = auth.uid() AND m.status = 'active'
    AND public.has_workspace_permission(m.workspace_id, m.user_id, p_permission);
$$;

-- ============================================================
-- TRIGGERS
-- ============================================================
-- A new role drops the options that do not fit it. Options that are set must fit the role.
CREATE OR REPLACE FUNCTION public.check_member_permissions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_options text[] := public.role_permission_options(NEW.role);
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.permissions IS NOT DISTINCT FROM OLD.permissions THEN
    NEW.permissions := ARRAY(SELECT x FROM unnest(OLD.permissions) x WHERE x = ANY (v_options));
  ELSIF NOT coalesce(NEW.permissions, '{}') <@ v_options THEN
    RAISE EXCEPTION 'This role cannot have one of these permissions';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_member_permissions_trg BEFORE INSERT OR UPDATE OF role, permissions
  ON public.workspace_members FOR EACH ROW EXECUTE FUNCTION public.check_member_permissions();

-- Direct writes only. Sharing, reconnecting and removing go through the functions and the server.
-- A shared account cannot be edited at all: its tokens and network id decide where teammates' posts go.
CREATE OR REPLACE FUNCTION public.guard_social_account()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF num_nonnulls(NEW.workspace_id, NEW.last_connected_by, NEW.last_connected_at) > 0 THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
  ELSIF OLD.workspace_id IS NOT NULL OR NEW.workspace_id IS NOT NULL
    OR (NEW.id, NEW.user_id, NEW.last_connected_by, NEW.last_connected_at)
       IS DISTINCT FROM (OLD.id, OLD.user_id, OLD.last_connected_by, OLD.last_connected_at) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER guard_social_account_trg BEFORE INSERT OR UPDATE ON public.social_accounts
  FOR EACH ROW WHEN (current_user IN ('authenticated', 'anon')) EXECUTE FUNCTION public.guard_social_account();

-- An account that leaves a workspace leaves its groups and assignments.
CREATE OR REPLACE FUNCTION public.clear_account_sharing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM member_account_access x WHERE x.account_id = NEW.id AND x.workspace_id IS DISTINCT FROM NEW.workspace_id;
  DELETE FROM account_group_members gm USING account_groups g
  WHERE gm.account_id = NEW.id AND g.id = gm.group_id AND g.workspace_id IS DISTINCT FROM NEW.workspace_id;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER clear_account_sharing_trg AFTER UPDATE OF workspace_id ON public.social_accounts
  FOR EACH ROW WHEN (OLD.workspace_id IS DISTINCT FROM NEW.workspace_id) EXECUTE FUNCTION public.clear_account_sharing();

-- Deleting a workspace makes its accounts private. A shared double of a private account goes away.
CREATE OR REPLACE FUNCTION public.release_workspace_accounts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM social_accounts a
  WHERE a.workspace_id = OLD.id AND a.external_id <> '' AND EXISTS (
    SELECT 1 FROM social_accounts b WHERE b.workspace_id IS NULL AND b.user_id = a.user_id
      AND b.platform = a.platform AND b.external_id = a.external_id);
  UPDATE social_accounts SET workspace_id = NULL WHERE workspace_id = OLD.id;
  RETURN OLD;
END;
$$;
CREATE OR REPLACE TRIGGER release_workspace_accounts_trg BEFORE DELETE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.release_workspace_accounts();

-- Direct writes of an author. The same rules are checked again by post_publish_refusal.
CREATE OR REPLACE FUNCTION public.guard_publishing_post()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_sending boolean := coalesce(NEW.status IN ('scheduled', 'queued', 'publishing'), false);
  v_changed boolean := true;  -- something the approver decided on
  v_check boolean := true;    -- another workspace or account, or on its way out
  v_needs_approval boolean := public.needs_post_approval(NEW.workspace_id, NEW.user_id);
  v_refusal text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'published' OR NEW.approval_status IS DISTINCT FROM 'none'
       OR num_nonnulls(NEW.approval_note, NEW.approval_requested_at, NEW.reviewed_by, NEW.reviewed_at) > 0 THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
  ELSE
    v_changed := (NEW.content, NEW.title, NEW.media_urls, NEW.link_url, NEW.hashtags, NEW.content_type, NEW.metadata,
                  NEW.social_account_id, NEW.platform, NEW.scheduled_at, NEW.workspace_id)
      IS DISTINCT FROM (OLD.content, OLD.title, OLD.media_urls, OLD.link_url, OLD.hashtags, OLD.content_type, OLD.metadata,
                  OLD.social_account_id, OLD.platform, OLD.scheduled_at, OLD.workspace_id);
    IF (NEW.id, NEW.user_id, NEW.approval_status, NEW.approval_note, NEW.approval_requested_at, NEW.reviewed_by, NEW.reviewed_at,
        NEW.published_at, NEW.external_post_id, NEW.external_permalink, NEW.platform_response)
       IS DISTINCT FROM (OLD.id, OLD.user_id, OLD.approval_status, OLD.approval_note, OLD.approval_requested_at, OLD.reviewed_by, OLD.reviewed_at,
        OLD.published_at, OLD.external_post_id, OLD.external_permalink, OLD.platform_response)
       OR (OLD.workspace_id IS NOT NULL AND NEW.workspace_id IS DISTINCT FROM OLD.workspace_id)
       OR (NEW.status IS NOT DISTINCT FROM 'published') <> (OLD.status IS NOT DISTINCT FROM 'published')
       OR (OLD.status = 'published' AND v_changed) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;

    IF v_changed AND OLD.approval_status IN ('pending', 'approved') THEN
      NEW.approval_status := 'none';
      NEW.approval_note := NULL;
      NEW.approval_requested_at := NULL;
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    IF v_changed AND v_sending AND v_needs_approval AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
      NEW.status := 'draft';
      v_sending := false;
    END IF;
    v_check := (NEW.workspace_id, NEW.social_account_id) IS DISTINCT FROM (OLD.workspace_id, OLD.social_account_id)
      OR (v_sending AND (v_changed OR NEW.status IS DISTINCT FROM OLD.status));
  END IF;

  -- Cancelling, or changing the text of a draft, stays possible after access has ended.
  IF v_check THEN
    v_refusal := public.post_target_refusal(NEW.user_id, NEW.workspace_id, NEW.social_account_id);
    IF v_refusal IS NOT NULL THEN
      RAISE EXCEPTION '%', v_refusal;
    END IF;
    IF v_sending AND v_needs_approval AND NEW.approval_status <> 'approved' THEN
      RAISE EXCEPTION 'This post needs approval first';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER guard_publishing_post_trg BEFORE INSERT OR UPDATE ON public.publishing_posts
  FOR EACH ROW WHEN (current_user IN ('authenticated', 'anon')) EXECUTE FUNCTION public.guard_publishing_post();

-- Without a column list: the guard can set a post back to draft when only its text was sent.
CREATE OR REPLACE TRIGGER sync_publishing_queue_trg AFTER INSERT OR UPDATE ON public.publishing_posts
  FOR EACH ROW EXECUTE FUNCTION public.sync_publishing_queue();

-- "Publish now" of a post that may not go out raises the reason. Otherwise as before.
CREATE OR REPLACE FUNCTION public.begin_publish_now(p_post_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
  v_refusal text;
BEGIN
  UPDATE publishing_posts p
  SET status = 'publishing',
      metadata = coalesce(p.metadata, '{}'::jsonb) || jsonb_build_object('publish_now_at', now())
  WHERE p.id = p_post_id
    AND p.user_id = p_user_id
    AND p.status IN ('draft', 'publishing')
    AND NOT EXISTS (
      SELECT 1 FROM publishing_queue q
      WHERE q.post_id = p.id AND q.status = 'processing'
    )
    AND (
      NOT (coalesce(p.metadata, '{}'::jsonb) ? 'publish_now_at')
      OR (p.metadata->>'publish_now_at')::timestamptz < now() - interval '10 minutes'
    )
  RETURNING p.id INTO v_id;

  IF v_id IS NULL THEN RETURN false; END IF;
  v_refusal := public.post_publish_refusal(v_id);
  IF v_refusal IS NOT NULL THEN
    RAISE EXCEPTION '%', v_refusal;
  END IF;
  RETURN true;
END;
$$;

-- ============================================================
-- ACCESS RULES OF EXISTING TABLES
-- ============================================================
-- The person who connected a shared account loses the row when they are no longer an active member.
ALTER POLICY "Users can view own social accounts" ON public.social_accounts
  USING (auth.uid() = user_id AND (workspace_id IS NULL OR workspace_id IN (SELECT public.my_workspaces(NULL))));
ALTER POLICY "Users can update own social accounts" ON public.social_accounts
  USING (auth.uid() = user_id AND (workspace_id IS NULL OR workspace_id IN (SELECT public.my_workspaces(NULL))));
ALTER POLICY "Users can delete own social accounts" ON public.social_accounts
  USING (auth.uid() = user_id AND (workspace_id IS NULL OR workspace_id IN (SELECT public.my_workspaces(NULL))));
ALTER POLICY account_metrics_select ON public.account_metrics
  USING (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.social_accounts a WHERE a.id = account_metrics.account_id));

-- These come on top of the policies that exist.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inbox_conversations', 'inbox_messages', 'inbox_labels', 'inbox_saved_replies'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS inbox_option ON public.%I', t);
    EXECUTE format('CREATE POLICY inbox_option ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING (workspace_id IN (SELECT public.my_workspaces(''inbox'')))
      WITH CHECK (workspace_id IN (SELECT public.my_workspaces(''inbox'')))', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS library_option ON public.ai_content_library;
CREATE POLICY library_option ON public.ai_content_library AS RESTRICTIVE FOR ALL TO authenticated
  USING (workspace_id IS NULL OR workspace_id IN (SELECT public.my_workspaces('library')) OR (SELECT public.is_admin()))
  WITH CHECK (workspace_id IS NULL OR workspace_id IN (SELECT public.my_workspaces('library')) OR (SELECT public.is_admin()));

-- Everybody keeps their own uploads, because the composer stores the files of a post here.
DROP POLICY IF EXISTS library_option ON public.media_library;
CREATE POLICY library_option ON public.media_library AS RESTRICTIVE FOR ALL TO authenticated
  USING (uploaded_by = auth.uid() OR workspace_id IN (SELECT public.my_workspaces('library')) OR (SELECT public.is_admin()))
  WITH CHECK (uploaded_by = auth.uid() OR workspace_id IN (SELECT public.my_workspaces('library')) OR (SELECT public.is_admin()));

-- ============================================================
-- ACCOUNTS
-- ============================================================
CREATE OR REPLACE FUNCTION public.list_workspace_accounts(
  p_workspace_id uuid, p_search text, p_platforms text[], p_group_ids uuid[], p_statuses text[], p_member_id uuid, p_limit int, p_offset int)
RETURNS TABLE (id uuid, platform text, name text, username text, avatar_url text, profile_url text, connection_status text,
  is_active boolean, is_mine boolean, is_shared boolean, connected_by uuid, connected_by_name text, last_connected_at timestamptz,
  followers bigint, group_ids uuid[], member_count int, board_name text, can_post boolean, can_manage boolean,
  created_at timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.workspace_role(p_workspace_id, v_uid);
  v_admin boolean := coalesce(v_role IN ('owner', 'admin'), false);
  v_publish boolean := public.has_workspace_permission(p_workspace_id, v_uid, 'publish');
  v_search text := lower(btrim(coalesce(p_search, '')));
BEGIN
  IF v_role IS NULL OR (p_member_id IS NOT NULL AND NOT v_admin) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  WITH matching AS (
    SELECT a.*, coalesce(nullif(a.account_display_name, ''), a.account_username) AS label, count(*) OVER () AS total
    FROM social_accounts a
    WHERE a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)
      -- strpos has no wildcards, so % and _ in the search are ordinary characters.
      AND (v_search = '' OR strpos(lower(a.account_display_name), v_search) > 0 OR strpos(lower(a.account_username), v_search) > 0)
      AND (coalesce(cardinality(p_platforms), 0) = 0 OR a.platform = ANY (p_platforms))
      AND (coalesce(cardinality(p_statuses), 0) = 0 OR a.connection_status = ANY (p_statuses))
      AND (coalesce(cardinality(p_group_ids), 0) = 0 OR a.id IN (
        SELECT gm.account_id FROM account_group_members gm JOIN account_groups g ON g.id = gm.group_id
        WHERE g.workspace_id = p_workspace_id AND g.id = ANY (p_group_ids)))
      AND (p_member_id IS NULL OR a.id IN (
        SELECT s.account_id FROM public.usable_shared_accounts(p_workspace_id, p_member_id, NULL) s))
  ), page AS MATERIALIZED (
    SELECT * FROM matching m ORDER BY lower(m.label), m.id
    LIMIT greatest(1, least(coalesce(p_limit, 1000), 1000)) OFFSET greatest(0, coalesce(p_offset, 0))
  ), in_groups AS MATERIALIZED (
    SELECT gm.account_id, array_agg(g.id ORDER BY lower(g.name), g.id) AS ids
    FROM account_groups g JOIN account_group_members gm ON gm.group_id = g.id
    WHERE g.workspace_id = p_workspace_id AND v_role <> 'client' AND gm.account_id IN (SELECT p.id FROM page p)
    GROUP BY gm.account_id
  ), member_counts AS MATERIALIZED (  -- active members who are not admins: assigned, through a group, or the connector
    SELECT u.account_id, count(DISTINCT u.user_id)::int AS n
    FROM (
      SELECT x.account_id, x.user_id FROM member_account_access x WHERE x.workspace_id = p_workspace_id
      UNION ALL
      SELECT gm.account_id, x.user_id FROM member_group_access x JOIN account_group_members gm ON gm.group_id = x.group_id
      WHERE x.workspace_id = p_workspace_id
      UNION ALL
      SELECT p.id, p.user_id FROM page p
    ) u
    JOIN workspace_members m ON m.workspace_id = p_workspace_id AND m.user_id = u.user_id AND m.status = 'active' AND m.role <> 'admin'
    JOIN workspaces w ON w.id = p_workspace_id AND w.owner_id <> u.user_id
    WHERE v_admin AND u.account_id IN (SELECT p.id FROM page p)
    GROUP BY u.account_id
  )
  SELECT p.id, p.platform, p.label, p.account_username, p.account_avatar_url, p.profile_url, p.connection_status,
    p.is_active, p.user_id = v_uid, p.workspace_id IS NOT NULL,
    coalesce(p.last_connected_by, p.user_id), nullif(up.full_name, ''), p.last_connected_at,
    am.followers, coalesce(ig.ids, '{}'),
    CASE WHEN v_admin AND p.workspace_id IS NOT NULL THEN coalesce(mc.n, 0) END,
    CASE WHEN p.platform = 'pinterest' THEN p.extra_data->>'default_board_name' END,
    p.workspace_id IS NULL OR v_publish, p.id IN (SELECT x.account_id FROM public.managed_accounts(p_workspace_id, v_uid, NULL) x), p.created_at, p.total
  FROM page p
  LEFT JOIN users_profile up ON up.id = coalesce(p.last_connected_by, p.user_id)
  LEFT JOIN account_metrics am ON am.account_id = p.id
  LEFT JOIN in_groups ig ON ig.account_id = p.id
  LEFT JOIN member_counts mc ON mc.account_id = p.id
  ORDER BY lower(p.label), p.id;
END;
$$;

-- All or nothing. The unique index decides, so two calls at the same moment also get the message.
CREATE OR REPLACE FUNCTION public.share_accounts(p_workspace_id uuid, p_account_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.workspace_role(p_workspace_id, v_uid);
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_count int;
BEGIN
  IF v_role IS NULL OR (v_role = 'client' AND NOT public.can_connect_accounts(p_workspace_id, v_uid)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  PERFORM 1 FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.user_id = v_uid ORDER BY a.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.user_id = v_uid AND a.workspace_id = p_workspace_id) THEN
    RAISE EXCEPTION 'This account is already in your team';
  END IF;
  BEGIN
    UPDATE social_accounts a SET workspace_id = p_workspace_id
    WHERE a.id = ANY (v_ids) AND a.user_id = v_uid AND a.workspace_id IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This account is already in your team';
  END;
  IF v_count <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  -- A post for a shared account needs its workspace. Without this the own scheduled ones would be refused later.
  UPDATE publishing_posts p SET workspace_id = p_workspace_id
  WHERE p.social_account_id = ANY (v_ids) AND p.user_id = v_uid AND p.workspace_id IS NULL AND p.status IN ('scheduled', 'queued');
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.unshare_accounts(p_workspace_id uuid, p_account_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_count int;
BEGIN
  IF public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  PERFORM 1 FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.user_id = v_uid AND a.workspace_id = p_workspace_id
  ORDER BY a.id FOR UPDATE;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF EXISTS (SELECT 1 FROM publishing_posts p WHERE p.social_account_id = ANY (v_ids) AND p.user_id <> v_uid
             AND p.status IN ('scheduled', 'queued', 'publishing')) THEN
    RAISE EXCEPTION 'A teammate has a scheduled post for this account';
  END IF;
  BEGIN
    UPDATE social_accounts a SET workspace_id = NULL WHERE a.id = ANY (v_ids);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You already have this account as a private account';
  END;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_accounts(p_workspace_id uuid, p_account_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_count int;
BEGIN
  IF public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  DELETE FROM social_accounts a
  WHERE a.id = ANY (v_ids)
    AND a.id IN (SELECT m.account_id FROM public.managed_accounts(p_workspace_id, v_uid, NULL) m);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN v_count;
END;
$$;

-- ============================================================
-- MEMBERS AND INVITATIONS
-- ============================================================
-- Every account must be shared with the workspace and every group must belong to it.
CREATE OR REPLACE FUNCTION public.check_access_lists(p_workspace_id uuid, p_account_ids uuid[], p_group_ids uuid[])
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(p_account_ids) x WHERE NOT EXISTS (
      SELECT 1 FROM social_accounts a WHERE a.id = x AND a.workspace_id = p_workspace_id)) THEN
    RAISE EXCEPTION 'Share this account with the team first';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_group_ids) x WHERE NOT EXISTS (
      SELECT 1 FROM account_groups g WHERE g.id = x AND g.workspace_id = p_workspace_id)) THEN
    RAISE EXCEPTION 'Group not found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_member_access(p_workspace_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.can_manage_workspace(p_workspace_id) OR NOT EXISTS (
      SELECT 1 FROM workspace_members m WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN jsonb_build_object(
    'account_ids', coalesce((SELECT jsonb_agg(x.account_id ORDER BY x.account_id) FROM member_account_access x
      WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id), '[]'::jsonb),
    'group_ids', coalesce((SELECT jsonb_agg(x.group_id ORDER BY x.group_id) FROM member_group_access x
      WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.set_member_access(p_workspace_id uuid, p_user_id uuid, p_account_ids uuid[], p_group_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_accounts uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_groups uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_group_ids) x WHERE x IS NOT NULL);
BEGIN
  IF NOT public.can_manage_workspace(p_workspace_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  -- The lock makes two saves for the same member wait for each other.
  PERFORM 1 FROM workspace_members m WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  PERFORM public.check_access_lists(p_workspace_id, v_accounts, v_groups);

  DELETE FROM member_account_access x
  WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id AND x.account_id <> ALL (v_accounts);
  DELETE FROM member_group_access x
  WHERE x.workspace_id = p_workspace_id AND x.user_id = p_user_id AND x.group_id <> ALL (v_groups);
  INSERT INTO member_account_access (workspace_id, user_id, account_id, added_by)
  SELECT p_workspace_id, p_user_id, x, auth.uid() FROM unnest(v_accounts) x ON CONFLICT DO NOTHING;
  INSERT INTO member_group_access (workspace_id, user_id, group_id, added_by)
  SELECT p_workspace_id, p_user_id, x, auth.uid() FROM unnest(v_groups) x ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_member_role(p_workspace_id uuid, p_user_id uuid, p_role text, p_permissions text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_permissions text[] := ARRAY(SELECT DISTINCT x FROM unnest(p_permissions) x);
BEGIN
  IF NOT public.can_manage_workspace(p_workspace_id) OR p_user_id = auth.uid()
     OR public.is_workspace_owner(p_workspace_id, p_user_id)
     OR coalesce(p_role, '') NOT IN ('admin', 'manager', 'content_creator', 'client') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  -- Checked here too: the trigger filters options that stayed the same.
  IF NOT v_permissions <@ public.role_permission_options(p_role) THEN
    RAISE EXCEPTION 'This role cannot have one of these permissions';
  END IF;
  UPDATE workspace_members m SET role = p_role, permissions = v_permissions
  WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_workspace_invitation(
  p_workspace_id uuid, p_email text, p_role text, p_permissions text[], p_account_ids uuid[], p_group_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_token text;
  v_id uuid;
  v_permissions text[] := ARRAY(SELECT DISTINCT x FROM unnest(p_permissions) x);
  v_accounts uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_groups uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_group_ids) x WHERE x IS NOT NULL);
BEGIN
  IF NOT public.can_manage_workspace(p_workspace_id) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  IF NOT v_permissions <@ public.role_permission_options(p_role) THEN
    RAISE EXCEPTION 'This role cannot have one of these permissions';
  END IF;
  PERFORM public.check_access_lists(p_workspace_id, v_accounts, v_groups);
  IF EXISTS (SELECT 1 FROM workspace_members m JOIN auth.users u ON u.id = m.user_id
             WHERE m.workspace_id = p_workspace_id AND lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'This person is already a member';
  END IF;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  DELETE FROM workspace_invitations WHERE workspace_id = p_workspace_id AND invite_email = v_email AND status = 'pending';
  INSERT INTO workspace_invitations (workspace_id, invite_email, role, token_hash, invited_by, permissions, account_ids, group_ids)
  VALUES (p_workspace_id, v_email, p_role, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), auth.uid(), v_permissions, v_accounts, v_groups)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'token', v_token);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_workspace_invitation(p_workspace_id uuid, p_email text, p_role text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.create_workspace_invitation(p_workspace_id, p_email, p_role, NULL::text[], NULL::uuid[], NULL::uuid[]);
$$;

CREATE OR REPLACE FUNCTION public.accept_workspace_invitation(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
  INSERT INTO workspace_members (workspace_id, user_id, role, status, invited_by, invite_email, invited_at, joined_at, permissions)
  VALUES (v_inv.workspace_id, auth.uid(), v_inv.role, 'active', v_inv.invited_by, v_inv.invite_email, v_inv.created_at, now(), v_inv.permissions)
  ON CONFLICT (workspace_id, user_id) DO NOTHING;
  IF FOUND THEN
    -- Accounts and groups that left the workspace since the invitation are skipped.
    INSERT INTO member_account_access (workspace_id, user_id, account_id, added_by)
    SELECT v_inv.workspace_id, auth.uid(), a.id, v_inv.invited_by FROM social_accounts a
    WHERE a.id = ANY (v_inv.account_ids) AND a.workspace_id = v_inv.workspace_id;
    INSERT INTO member_group_access (workspace_id, user_id, group_id, added_by)
    SELECT v_inv.workspace_id, auth.uid(), g.id, v_inv.invited_by FROM account_groups g
    WHERE g.id = ANY (v_inv.group_ids) AND g.workspace_id = v_inv.workspace_id;
  END IF;
  UPDATE workspace_invitations SET status = 'accepted', accepted_at = now(), accepted_by = auth.uid() WHERE id = v_inv.id;
  RETURN jsonb_build_object('workspace_id', v_inv.workspace_id, 'role', v_inv.role);
END;
$$;

-- ============================================================
-- APPROVAL
-- ============================================================
-- Returns how many posts are waiting now because of this call. One wrong post stops them all.
CREATE OR REPLACE FUNCTION public.submit_posts_for_approval(p_post_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_post_ids) x WHERE x IS NOT NULL);
  v_count int;
  v_refusal text;
BEGIN
  PERFORM 1 FROM publishing_posts p
  WHERE p.id = ANY (v_ids) AND p.user_id = v_uid AND p.status IN ('draft', 'scheduled', 'queued', 'failed', 'cancelled')
  ORDER BY p.id FOR UPDATE;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_uid IS NULL OR v_count <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  SELECT CASE WHEN NOT public.needs_post_approval(p.workspace_id, p.user_id) THEN 'This post does not need approval'
              WHEN p.social_account_id IS NULL THEN 'You cannot post to this account'
              ELSE public.post_target_refusal(p.user_id, p.workspace_id, p.social_account_id) END AS reason
  INTO v_refusal
  FROM publishing_posts p WHERE p.id = ANY (v_ids) ORDER BY 1 NULLS LAST LIMIT 1;
  IF v_refusal IS NOT NULL THEN
    RAISE EXCEPTION '%', v_refusal;
  END IF;

  UPDATE publishing_posts p
  -- A new time for every request: review_post compares it.
  SET status = 'draft', approval_status = 'pending', approval_requested_at = clock_timestamp(),
      approval_note = NULL, reviewed_by = NULL, reviewed_at = NULL
  WHERE p.id = ANY (v_ids)
    AND NOT (p.approval_status = 'pending' AND p.status = 'draft')
    AND NOT (p.approval_status = 'approved' AND p.status IN ('scheduled', 'queued'));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

DROP FUNCTION IF EXISTS public.review_post(uuid, text, text);
-- p_requested_at is the approval_requested_at of the version the approver read.
CREATE OR REPLACE FUNCTION public.review_post(p_post_id uuid, p_decision text, p_note text, p_requested_at timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_post publishing_posts%ROWTYPE;
  v_refusal text;
BEGIN
  -- The rights are checked before the lock, so an outsider cannot hold up a post.
  SELECT * INTO v_post FROM publishing_posts p WHERE p.id = p_post_id;
  IF NOT FOUND OR NOT public.can_review_post(v_uid, v_post.workspace_id, v_post.user_id, v_post.social_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF coalesce(p_decision, '') NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Choose approved or rejected';
  END IF;
  SELECT * INTO v_post FROM publishing_posts p WHERE p.id = p_post_id FOR UPDATE;
  IF NOT FOUND OR p_requested_at IS NULL OR p_requested_at IS DISTINCT FROM v_post.approval_requested_at THEN
    RAISE EXCEPTION 'This post was changed. Read it again.';
  END IF;
  IF v_post.approval_status <> 'pending' OR v_post.status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'This post is not waiting for approval';
  END IF;
  -- The author may have moved it to another account between the two reads.
  IF NOT public.can_review_post(v_uid, v_post.workspace_id, v_post.user_id, v_post.social_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF p_decision = 'approved' THEN
    v_refusal := CASE WHEN v_post.social_account_id IS NULL THEN 'You cannot post to this account'
      ELSE public.post_target_refusal(v_post.user_id, v_post.workspace_id, v_post.social_account_id) END;
    IF v_refusal IS NOT NULL THEN
      RAISE EXCEPTION '%', v_refusal;
    END IF;
  END IF;

  UPDATE publishing_posts p
  SET approval_status = p_decision, approval_note = nullif(left(btrim(p_note), 1000), ''), reviewed_by = v_uid, reviewed_at = now(),
      status = CASE WHEN p_decision = 'approved' THEN 'scheduled' ELSE 'draft' END,
      scheduled_at = CASE WHEN p_decision = 'approved' THEN greatest(p.scheduled_at, now()) ELSE p.scheduled_at END
  WHERE p.id = p_post_id
  RETURNING p.status INTO v_post.status;
  RETURN v_post.status;
END;
$$;

DROP FUNCTION IF EXISTS public.list_posts_to_review(uuid, int, int);
CREATE FUNCTION public.list_posts_to_review(p_workspace_id uuid, p_limit int, p_offset int)
RETURNS TABLE (id uuid, author_id uuid, author_name text, account_id uuid, account_name text, platform text, title text, content text,
  media_urls text[], link_url text, scheduled_at timestamptz, approval_status text, approval_note text, approval_requested_at timestamptz,
  is_mine boolean, can_review boolean, total_count bigint, metadata jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  WITH waiting AS MATERIALIZED (
    SELECT p.*, p.approval_status = 'pending'
        AND public.can_review_post(v_uid, p.workspace_id, p.user_id, p.social_account_id) AS reviewable
    FROM publishing_posts p
    WHERE p.workspace_id = p_workspace_id AND p.status = 'draft' AND p.approval_status IN ('pending', 'rejected')
  )
  SELECT p.id, p.user_id, nullif(up.full_name, ''), p.social_account_id,
    coalesce(nullif(a.account_display_name, ''), a.account_username), p.platform, p.title, p.content, p.media_urls, p.link_url,
    p.scheduled_at, p.approval_status, p.approval_note, p.approval_requested_at, p.user_id = v_uid, p.reviewable, count(*) OVER (),
    -- Only the options that change what is published. Other keys are internal.
    jsonb_strip_nulls(jsonb_build_object(
      'youtube', CASE WHEN p.metadata #>> '{youtube,privacyStatus}' IS NOT NULL
        THEN jsonb_build_object('privacyStatus', p.metadata #>> '{youtube,privacyStatus}') END,
      'tiktok', CASE WHEN p.metadata #>> '{tiktok,privacyLevel}' IS NOT NULL
        THEN jsonb_build_object('privacyLevel', p.metadata #>> '{tiktok,privacyLevel}') END))
  FROM waiting p
  LEFT JOIN users_profile up ON up.id = p.user_id
  LEFT JOIN social_accounts a ON a.id = p.social_account_id
  WHERE p.reviewable OR p.user_id = v_uid
  ORDER BY p.approval_requested_at, p.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 1000)) OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

-- ============================================================
-- GROUPS AND REPORTS (ADR-005) WITH THE NEW RULES
-- ============================================================
CREATE OR REPLACE FUNCTION public.list_account_groups(p_workspace_id uuid)
RETURNS TABLE (id uuid, name text, description text, color text, created_at timestamptz, accounts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF public.account_group_role(p_workspace_id, auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  WITH members AS MATERIALIZED (
    SELECT gm.group_id, jsonb_agg(jsonb_build_object(
        'id', a.id,
        'platform', a.platform,
        'name', coalesce(nullif(a.account_display_name, ''), a.account_username),
        'username', a.account_username,
        'avatar_url', a.account_avatar_url,
        'connection_status', a.connection_status,
        'is_active', a.is_active,
        'is_mine', a.user_id = auth.uid()
      ) ORDER BY a.platform, lower(coalesce(nullif(a.account_display_name, ''), a.account_username)), a.id) AS accounts
    FROM public.usable_shared_accounts(p_workspace_id, auth.uid(), NULL) u
    JOIN social_accounts a ON a.id = u.account_id
    JOIN account_group_members gm ON gm.account_id = a.id
    GROUP BY gm.group_id
  )
  SELECT g.id, g.name, g.description, g.color, g.created_at, coalesce(m.accounts, '[]'::jsonb)
  FROM public.reachable_groups(p_workspace_id, auth.uid()) r
  JOIN account_groups g ON g.id = r.group_id
  LEFT JOIN members m ON m.group_id = g.id
  ORDER BY lower(g.name), g.id;
END;
$$;

-- The list replaces the accounts the caller can use. Accounts of the group that the caller cannot see stay.
CREATE OR REPLACE FUNCTION public.save_account_group(
  p_workspace_id uuid, p_group_id uuid, p_name text, p_description text, p_color text, p_account_ids uuid[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_group uuid := p_group_id;
  v_name text := regexp_replace(coalesce(p_name, ''), '^\s+|\s+$', '', 'g');
  v_description text := nullif(btrim(p_description), '');
  v_color text := lower(nullif(btrim(p_color), ''));
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_usable uuid[];
BEGIN
  IF public.account_group_role(p_workspace_id, v_uid) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF p_group_id IS NOT NULL THEN
    -- The lock makes member changes of the same group wait for each other.
    PERFORM 1 FROM account_groups g WHERE g.id = p_group_id
      AND g.id IN (SELECT r.group_id FROM public.reachable_groups(p_workspace_id, v_uid) r) FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Group not found';
    END IF;
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'Enter a group name';
  END IF;

  v_usable := ARRAY(SELECT u.account_id FROM public.usable_shared_accounts(p_workspace_id, v_uid, NULL) u);
  IF EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.user_id = v_uid AND a.workspace_id IS NULL) THEN
    RAISE EXCEPTION 'Share this account with the team first';
  END IF;
  IF NOT v_ids <@ v_usable THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  -- The unique index decides, so two saves at the same moment also get the message.
  BEGIN
    IF p_group_id IS NULL THEN
      INSERT INTO account_groups (workspace_id, name, description, color, created_by)
      VALUES (p_workspace_id, v_name, v_description, v_color, v_uid)
      RETURNING id INTO v_group;
    ELSE
      UPDATE account_groups
      SET name = v_name, description = v_description, color = v_color, updated_at = now()
      WHERE id = p_group_id;
    END IF;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'A group with this name already exists';
  END;

  DELETE FROM account_group_members gm
  WHERE gm.group_id = v_group AND gm.account_id = ANY (v_usable) AND gm.account_id <> ALL (v_ids);
  INSERT INTO account_group_members (group_id, account_id, added_by)
  SELECT v_group, x, v_uid FROM unnest(v_ids) x ON CONFLICT (group_id, account_id) DO NOTHING;

  RETURN v_group;
END;
$$;

-- An unknown group gives the same error as a group the caller cannot reach.
CREATE OR REPLACE FUNCTION public.set_my_group_accounts(p_group_id uuid, p_account_ids uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
  v_workspace uuid;
BEGIN
  -- Checked before the lock, so an outsider cannot hold up a group. Adding an account must not open a group to the caller.
  SELECT g.workspace_id INTO v_workspace FROM account_groups g
  WHERE g.id = p_group_id AND g.id IN (SELECT r.group_id FROM public.reachable_groups(g.workspace_id, v_uid) r);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  PERFORM 1 FROM account_groups g WHERE g.id = p_group_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group not found';
  END IF;

  IF EXISTS (SELECT 1 FROM unnest(v_ids) x
             WHERE NOT EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = x AND a.user_id = v_uid)) THEN
    RAISE EXCEPTION 'You can only add accounts you connected';
  END IF;
  IF EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.workspace_id IS DISTINCT FROM v_workspace) THEN
    RAISE EXCEPTION 'Share this account with the team first';
  END IF;

  DELETE FROM account_group_members gm USING social_accounts a
  WHERE gm.group_id = p_group_id AND a.id = gm.account_id AND a.user_id = v_uid AND gm.account_id <> ALL (v_ids);
  INSERT INTO account_group_members (group_id, account_id, added_by)
  SELECT p_group_id, x, v_uid FROM unnest(v_ids) x ON CONFLICT (group_id, account_id) DO NOTHING;
END;
$$;

-- A group with accounts the caller cannot see is not theirs to delete: other members can depend on it.
CREATE OR REPLACE FUNCTION public.delete_account_group(p_group_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_workspace uuid;
BEGIN
  SELECT g.workspace_id INTO v_workspace FROM account_groups g
  WHERE g.id = p_group_id AND public.account_group_role(g.workspace_id, v_uid) = 'manager'
    AND g.id IN (SELECT r.group_id FROM public.reachable_groups(g.workspace_id, v_uid) r);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  PERFORM 1 FROM account_groups g WHERE g.id = p_group_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM account_group_members gm WHERE gm.group_id = p_group_id
             AND gm.account_id NOT IN (SELECT u.account_id FROM public.usable_shared_accounts(v_workspace, v_uid, NULL) u)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  DELETE FROM account_groups g WHERE g.id = p_group_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.report_accounts(p_workspace_id uuid, p_start date, p_end date)
RETURNS TABLE (id uuid, platform text, name text, username text, connection_status text, is_mine boolean,
  followers bigint, followers_start bigint, followers_start_day date, followers_end bigint, followers_end_day date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_workspace_permission(p_workspace_id, auth.uid(), 'analytics') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  SELECT a.id, a.platform, coalesce(nullif(a.account_display_name, ''), a.account_username), a.account_username,
    a.connection_status, a.user_id = auth.uid(),
    am.followers, f.followers, f.day, l.followers, l.day
  FROM social_accounts a
  LEFT JOIN account_metrics am ON am.account_id = a.id
  LEFT JOIN LATERAL (
    SELECT d.followers, d.day FROM account_metrics_daily d
    WHERE d.account_id = a.id AND d.day >= coalesce(p_start, '-infinity') AND d.day <= coalesce(p_end, 'infinity')
    ORDER BY d.day LIMIT 1) f ON true
  LEFT JOIN LATERAL (
    SELECT d.followers, d.day FROM account_metrics_daily d
    WHERE d.account_id = a.id AND d.day >= coalesce(p_start, '-infinity') AND d.day <= coalesce(p_end, 'infinity')
    ORDER BY d.day DESC LIMIT 1) l ON true
  WHERE a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, auth.uid()) v)
  ORDER BY a.platform, lower(coalesce(nullif(a.account_display_name, ''), a.account_username)), a.id;
END;
$$;

-- A shared account counts every author. A private one counts only the posts of the person who connected it.
CREATE OR REPLACE FUNCTION public.report_posts(
  p_workspace_id uuid, p_account_ids uuid[], p_start timestamptz, p_end timestamptz, p_limit int, p_offset int)
RETURNS TABLE (id uuid, account_id uuid, platform text, published_at timestamptz, title text, content text,
  content_type text, permalink text, likes bigint, comments bigint, shares bigint, views bigint, synced_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_workspace_permission(p_workspace_id, auth.uid(), 'analytics') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  SELECT p.id, a.id, p.platform, p.published_at, p.title, left(p.content, 500), p.content_type, p.external_permalink,
    pm.likes, pm.comments, pm.shares, pm.views, pm.synced_at
  FROM social_accounts a
  JOIN publishing_posts p ON p.social_account_id = a.id AND (a.workspace_id IS NOT NULL OR p.user_id = a.user_id)
  LEFT JOIN post_metrics pm ON pm.post_id = p.id
  WHERE a.id = ANY (p_account_ids)
    AND a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, auth.uid()) v)
    AND p.workspace_id = p_workspace_id
    AND p.status = 'published'
    AND (p_start IS NULL OR p.published_at >= p_start)
    AND (p_end IS NULL OR p.published_at < p_end)
  ORDER BY p.published_at DESC NULLS LAST, p.id
  LIMIT greatest(1, least(coalesce(p_limit, 1000), 1000))
  OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

DROP FUNCTION IF EXISTS public.shared_group_accounts(uuid);  -- replaced by usable_shared_accounts

-- ============================================================
-- METRICS
-- ============================================================
CREATE OR REPLACE FUNCTION public.metric_posts_for_account(p_account_id uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (post_id uuid, external_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, p.external_post_id
  FROM publishing_posts p
  JOIN social_accounts a ON a.id = p.social_account_id AND a.platform = p.platform
    AND (a.user_id = p.user_id OR a.workspace_id = p.workspace_id)
  LEFT JOIN post_metrics m ON m.post_id = p.id
  WHERE a.id = p_account_id
    AND p.status = 'published'
    AND p.published_at >= now() - interval '30 days'
    AND coalesce(p.external_post_id, '') <> ''
  ORDER BY m.attempted_at ASC NULLS FIRST, p.published_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 50), 50));
$$;

-- The sync writes the person who connected the account. The analytics page reads counts by author.
CREATE OR REPLACE FUNCTION public.set_post_metrics_author()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.user_id := coalesce((SELECT p.user_id FROM publishing_posts p WHERE p.id = NEW.post_id), NEW.user_id);
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER set_post_metrics_author_trg BEFORE INSERT OR UPDATE ON public.post_metrics
  FOR EACH ROW EXECUTE FUNCTION public.set_post_metrics_author();

-- ============================================================
-- MEDIA OF A WAITING OR APPROVED POST CANNOT BE SWAPPED
-- ============================================================
-- The names inside the bucket post-media that these links open, read as a web server reads them:
-- without query and fragment, dot segments resolved, then percent-decoded once.
CREATE OR REPLACE FUNCTION public.post_media_paths(p_urls text[])
RETURNS text[] LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $$
DECLARE
  v_url text;
  v_prev text;
  v_paths text[] := '{}';
BEGIN
  FOREACH v_url IN ARRAY coalesce(p_urls, '{}') LOOP
    CONTINUE WHEN v_url IS NULL;
    v_url := replace(split_part(split_part(btrim(regexp_replace(v_url, '[\t\n\r]', '', 'g')), '#', 1), '?', 1), '\', '/');
    v_url := regexp_replace(v_url, '%2e', '.', 'gi');
    LOOP
      v_prev := v_url;
      v_url := regexp_replace(v_url, '/\.(/|$)', '/');
      EXIT WHEN v_url = v_prev;
    END LOOP;
    LOOP
      v_prev := v_url;
      v_url := regexp_replace(v_url, '/(?!\.\./)[^/]*/\.\.(/|$)', '/');
      EXIT WHEN v_url = v_prev;
    END LOOP;
    IF position('%' IN v_url) > 0 THEN
      BEGIN
        SELECT convert_from(string_agg(CASE WHEN m.part[1] ~ '^%[0-9a-fA-F]{2}$' THEN decode(substr(m.part[1], 2), 'hex')
                                            ELSE convert_to(m.part[1], 'UTF8') END, ''::bytea ORDER BY m.ord), 'UTF8')
        INTO v_url FROM regexp_matches(v_url, '%[0-9a-fA-F]{2}|[^%]+|%', 'g') WITH ORDINALITY m(part, ord);
      EXCEPTION WHEN character_not_in_repertoire OR untranslatable_character THEN
        NULL;  -- Not valid text, so no file has this name.
      END;
    END IF;
    IF position('/post-media/' IN v_url) > 0 THEN
      v_paths := v_paths || substr(v_url, position('/post-media/' IN v_url) + 12);
    END IF;
  END LOOP;
  RETURN v_paths;
END;
$$;

DROP INDEX IF EXISTS public.publishing_posts_locked_media_idx;
CREATE INDEX publishing_posts_locked_media_idx ON public.publishing_posts USING gin (public.post_media_paths(media_urls))
  WHERE status IN ('scheduled', 'queued', 'publishing')
     OR (approval_status IN ('pending', 'approved') AND status IS DISTINCT FROM 'published');

-- True when a file in the caller's own folder belongs to a post that waits, is approved or is about to be published.
CREATE OR REPLACE FUNCTION public.post_media_locked(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(split_part(p_name, '/', 1) = auth.uid()::text, false) AND EXISTS (
    SELECT 1 FROM publishing_posts
    WHERE public.post_media_paths(media_urls) @> ARRAY[p_name]
      AND (status IN ('scheduled', 'queued', 'publishing')
     OR (approval_status IN ('pending', 'approved') AND status IS DISTINCT FROM 'published')));
$$;

DROP POLICY IF EXISTS post_media_keep_insert ON storage.objects;
CREATE POLICY post_media_keep_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id IS DISTINCT FROM 'post-media' OR NOT public.post_media_locked(name));
DROP POLICY IF EXISTS post_media_keep_delete ON storage.objects;
CREATE POLICY post_media_keep_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'post-media' OR NOT public.post_media_locked(name));

-- ============================================================
-- WHO MAY CALL WHAT
-- ============================================================
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'workspace_role(uuid, uuid)', 'role_permission_options(text)', 'has_workspace_permission(uuid, uuid, text)',
    'usable_shared_accounts(uuid, uuid, uuid)', 'visible_accounts(uuid, uuid)', 'managed_accounts(uuid, uuid, uuid)', 'reachable_groups(uuid, uuid)',
    'can_use_account(uuid, uuid, text)', 'can_connect_accounts(uuid, uuid)', 'needs_post_approval(uuid, uuid)',
    'post_target_refusal(uuid, uuid, uuid)', 'post_publish_refusal(uuid)', 'can_review_post(uuid, uuid, uuid, uuid)',
    'check_access_lists(uuid, uuid[], uuid[])', 'account_group_role(uuid, uuid)', 'begin_publish_now(uuid, uuid)',
    'metric_posts_for_account(uuid, integer)', 'check_member_permissions()', 'guard_social_account()', 'clear_account_sharing()',
    'release_workspace_accounts()', 'guard_publishing_post()', 'set_post_metrics_author()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'my_workspaces(text)',
    'list_workspace_accounts(uuid, text, text[], uuid[], text[], uuid, int, int)',
    'share_accounts(uuid, uuid[])', 'unshare_accounts(uuid, uuid[])', 'remove_accounts(uuid, uuid[])',
    'get_member_access(uuid, uuid)', 'set_member_access(uuid, uuid, uuid[], uuid[])', 'set_member_role(uuid, uuid, text, text[])',
    'create_workspace_invitation(uuid, text, text)', 'create_workspace_invitation(uuid, text, text, text[], uuid[], uuid[])',
    'accept_workspace_invitation(text)',
    'submit_posts_for_approval(uuid[])', 'review_post(uuid, text, text, timestamptz)', 'post_media_paths(text[])', 'post_media_locked(text)', 'list_posts_to_review(uuid, int, int)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
