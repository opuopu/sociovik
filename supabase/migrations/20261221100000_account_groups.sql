/*
  # Account groups and performance reports (ADR-005)

  - account_groups / account_group_members: named sets of social accounts in a workspace.
    No direct access; everything goes through the functions below.
  - Staff: the workspace owner and active admins, managers and content creators.
    Managers: the workspace owner and active admins and managers.
  - Only the owner of an account can add it. It is shared while it is in a group and its owner is staff.
  - Tokens and other private columns of social_accounts are never returned.

  Idempotent. Existing tables are not changed.
*/

-- ============================================================
-- TABLES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.account_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description text CHECK (char_length(description) <= 300),
  color text CHECK (color ~ '^#[0-9a-f]{6}$'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS account_groups_workspace_name_key
  ON public.account_groups (workspace_id, lower(name));

CREATE TABLE IF NOT EXISTS public.account_group_members (
  group_id uuid NOT NULL REFERENCES public.account_groups(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,  -- the account owner who agreed to share it
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, account_id)
);
CREATE INDEX IF NOT EXISTS account_group_members_account_idx ON public.account_group_members (account_id);

ALTER TABLE public.account_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_group_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_groups, public.account_group_members FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_groups, public.account_group_members TO service_role;

-- ============================================================
-- INTERNAL HELPERS: they answer questions about other users, so no app role may call them.
-- ============================================================
-- 'manager', 'staff', or NULL for everybody else.
CREATE OR REPLACE FUNCTION public.account_group_role(p_workspace_id uuid, p_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM workspaces w WHERE w.id = p_workspace_id AND w.owner_id = p_user_id) THEN 'manager'
    ELSE (SELECT CASE WHEN m.role IN ('admin', 'manager') THEN 'manager' WHEN m.role = 'content_creator' THEN 'staff' END
          FROM workspace_members m
          WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id AND m.status = 'active')
  END;
$$;

-- Group members that count: added by the present owner of the account, who is still staff.
CREATE OR REPLACE FUNCTION public.shared_group_accounts(p_workspace_id uuid)
RETURNS TABLE (group_id uuid, account_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT gm.group_id, gm.account_id
  FROM account_groups g
  JOIN account_group_members gm ON gm.group_id = g.id
  JOIN social_accounts a ON a.id = gm.account_id AND a.user_id = gm.added_by
  WHERE g.workspace_id = p_workspace_id
    AND public.account_group_role(p_workspace_id, a.user_id) IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.account_group_role(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shared_group_accounts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_group_role(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.shared_group_accounts(uuid) TO service_role;

-- ============================================================
-- GROUPS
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
  WITH shared AS MATERIALIZED (SELECT s.group_id, s.account_id FROM public.shared_group_accounts(p_workspace_id) s)
  SELECT g.id, g.name, g.description, g.color, g.created_at,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'id', a.id,
          'platform', a.platform,
          'name', coalesce(nullif(a.account_display_name, ''), a.account_username),
          'username', a.account_username,
          'avatar_url', a.account_avatar_url,
          'connection_status', a.connection_status,
          'is_active', a.is_active,
          'is_mine', a.user_id = auth.uid()
        ) ORDER BY a.platform, lower(coalesce(nullif(a.account_display_name, ''), a.account_username)), a.id)
      FROM shared s JOIN social_accounts a ON a.id = s.account_id
      WHERE s.group_id = g.id
    ), '[]'::jsonb)
  FROM account_groups g
  WHERE g.workspace_id = p_workspace_id
  ORDER BY lower(g.name), g.id;
END;
$$;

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
BEGIN
  IF public.account_group_role(p_workspace_id, v_uid) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF p_group_id IS NOT NULL THEN
    -- The lock makes member changes of the same group wait for each other.
    PERFORM 1 FROM account_groups g WHERE g.id = p_group_id AND g.workspace_id = p_workspace_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Group not found';
    END IF;
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'Enter a group name';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(v_ids) x
    WHERE NOT EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = x AND a.user_id = v_uid)
      AND NOT EXISTS (SELECT 1 FROM account_group_members gm WHERE gm.group_id = p_group_id AND gm.account_id = x)
  ) THEN
    RAISE EXCEPTION 'You can only add accounts you connected';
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

  DELETE FROM account_group_members gm WHERE gm.group_id = v_group AND gm.account_id <> ALL (v_ids);
  INSERT INTO account_group_members AS gm (group_id, account_id, added_by)
  SELECT v_group, a.id, v_uid FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.user_id = v_uid
  ON CONFLICT (group_id, account_id) DO UPDATE SET added_by = EXCLUDED.added_by
    WHERE gm.added_by <> EXCLUDED.added_by;

  RETURN v_group;
END;
$$;

-- An unknown group gives the same error as a group of another workspace.
CREATE OR REPLACE FUNCTION public.set_my_group_accounts(p_group_id uuid, p_account_ids uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
BEGIN
  -- The role is checked before the lock, so an outsider cannot hold up a group.
  IF NOT EXISTS (SELECT 1 FROM account_groups g
                 WHERE g.id = p_group_id AND public.account_group_role(g.workspace_id, v_uid) IS NOT NULL) THEN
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

  DELETE FROM account_group_members gm USING social_accounts a
  WHERE gm.group_id = p_group_id AND a.id = gm.account_id AND a.user_id = v_uid AND gm.account_id <> ALL (v_ids);
  INSERT INTO account_group_members AS gm (group_id, account_id, added_by)
  SELECT p_group_id, a.id, v_uid FROM social_accounts a WHERE a.id = ANY (v_ids) AND a.user_id = v_uid
  ON CONFLICT (group_id, account_id) DO UPDATE SET added_by = EXCLUDED.added_by
    WHERE gm.added_by <> EXCLUDED.added_by;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_account_group(p_group_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM account_groups g
  WHERE g.id = p_group_id AND public.account_group_role(g.workspace_id, auth.uid()) = 'manager';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
END;
$$;

-- ============================================================
-- REPORTS. A NULL date means no limit on that side.
-- ============================================================
CREATE OR REPLACE FUNCTION public.report_accounts(p_workspace_id uuid, p_start date, p_end date)
RETURNS TABLE (id uuid, platform text, name text, username text, connection_status text, is_mine boolean,
  followers bigint, followers_start bigint, followers_start_day date, followers_end bigint, followers_end_day date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF public.account_group_role(p_workspace_id, auth.uid()) IS NULL THEN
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
  WHERE a.user_id = auth.uid()
     OR a.id IN (SELECT s.account_id FROM public.shared_group_accounts(p_workspace_id) s)
  ORDER BY a.platform, lower(coalesce(nullif(a.account_display_name, ''), a.account_username)), a.id;
END;
$$;

-- Users can edit their own posts, so a post counts only when it and the account have the same owner.
CREATE OR REPLACE FUNCTION public.report_posts(
  p_workspace_id uuid, p_account_ids uuid[], p_start timestamptz, p_end timestamptz, p_limit int, p_offset int)
RETURNS TABLE (id uuid, account_id uuid, platform text, published_at timestamptz, title text, content text,
  content_type text, permalink text, likes bigint, comments bigint, shares bigint, views bigint, synced_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF public.account_group_role(p_workspace_id, auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN QUERY
  SELECT p.id, a.id, p.platform, p.published_at, p.title, left(p.content, 500), p.content_type, p.external_permalink,
    pm.likes, pm.comments, pm.shares, pm.views, pm.synced_at
  FROM social_accounts a
  JOIN publishing_posts p ON p.social_account_id = a.id AND p.user_id = a.user_id
  LEFT JOIN post_metrics pm ON pm.post_id = p.id
  WHERE a.id = ANY (p_account_ids)
    AND (a.user_id = auth.uid()
         OR a.id IN (SELECT s.account_id FROM public.shared_group_accounts(p_workspace_id) s))
    AND p.workspace_id = p_workspace_id
    AND p.status = 'published'
    AND (p_start IS NULL OR p.published_at >= p_start)
    AND (p_end IS NULL OR p.published_at < p_end)
  ORDER BY p.published_at DESC NULLS LAST, p.id
  LIMIT greatest(1, least(coalesce(p_limit, 1000), 1000))
  OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

REVOKE ALL ON FUNCTION public.list_account_groups(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_account_group(uuid, uuid, text, text, text, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_group_accounts(uuid, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_account_group(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.report_accounts(uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.report_posts(uuid, uuid[], timestamptz, timestamptz, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_account_groups(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_account_group(uuid, uuid, text, text, text, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_group_accounts(uuid, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_account_group(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.report_accounts(uuid, date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.report_posts(uuid, uuid[], timestamptz, timestamptz, int, int) TO authenticated, service_role;
