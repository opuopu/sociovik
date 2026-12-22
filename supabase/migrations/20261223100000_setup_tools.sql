SET LOCAL lock_timeout = '5s';
/*
  Setup tools (ADR-016, task T-437): custom fields, mention groups, post tags.
  Additive. Not applied by the task.

  - custom_fields / custom_field_values: {{key}} placeholders, one value per social account.
  - mention_groups: handles per network.
  - post_tags / post_tag_links: workspace tags on posts.
  - list_workspace_posts gets a second version with p_tag_ids (the old one stays).
  Read: members with the publish right (values: only for accounts the reader may use, ADR-007).
  Change: owner, admin and manager (tag links: the author of the post).
*/

CREATE OR REPLACE FUNCTION public.can_manage_setup(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.workspace_role(p_workspace_id, auth.uid()) IN ('owner', 'admin', 'manager'), false);
$$;
REVOKE ALL ON FUNCTION public.can_manage_setup(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_setup(uuid) TO authenticated, service_role;

-- can_use_account is for the server only, so policies ask through this one (the caller's own rights).
CREATE OR REPLACE FUNCTION public.can_view_account(p_account_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.can_use_account(auth.uid(), p_account_id, 'view');
$$;
REVOKE ALL ON FUNCTION public.can_view_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_account(uuid) TO authenticated, service_role;

-- ============================================================
-- CUSTOM FIELDS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.custom_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, key)
);
CREATE TABLE IF NOT EXISTS public.custom_field_values (
  field_id uuid NOT NULL REFERENCES public.custom_fields(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  value text NOT NULL CHECK (length(value) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (field_id, account_id)
);
CREATE INDEX IF NOT EXISTS custom_field_values_account_idx ON public.custom_field_values (account_id);
CREATE INDEX IF NOT EXISTS custom_field_values_workspace_idx ON public.custom_field_values (workspace_id);

CREATE OR REPLACE FUNCTION public.check_custom_field()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM custom_fields f WHERE f.workspace_id = NEW.workspace_id) >= 100 THEN
    RAISE EXCEPTION 'There are 100 custom fields. Delete one first';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_custom_field_trg BEFORE INSERT ON public.custom_fields
  FOR EACH ROW EXECUTE FUNCTION public.check_custom_field();

CREATE OR REPLACE FUNCTION public.check_custom_field_value()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM custom_fields f WHERE f.id = NEW.field_id AND f.workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'This field belongs to another workspace';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = NEW.account_id AND a.workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'This account is not shared with the workspace';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_custom_field_value_trg BEFORE INSERT OR UPDATE ON public.custom_field_values
  FOR EACH ROW EXECUTE FUNCTION public.check_custom_field_value();

ALTER TABLE public.custom_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_field_values ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cf_select ON public.custom_fields;
DROP POLICY IF EXISTS cf_insert ON public.custom_fields;
DROP POLICY IF EXISTS cf_update ON public.custom_fields;
DROP POLICY IF EXISTS cf_delete ON public.custom_fields;
CREATE POLICY cf_select ON public.custom_fields FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY cf_insert ON public.custom_fields FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_setup(workspace_id));
CREATE POLICY cf_update ON public.custom_fields FOR UPDATE TO authenticated
  USING (public.can_manage_setup(workspace_id)) WITH CHECK (public.can_manage_setup(workspace_id));
CREATE POLICY cf_delete ON public.custom_fields FOR DELETE TO authenticated
  USING (public.can_manage_setup(workspace_id));
DROP POLICY IF EXISTS cfv_select ON public.custom_field_values;
DROP POLICY IF EXISTS cfv_insert ON public.custom_field_values;
DROP POLICY IF EXISTS cfv_update ON public.custom_field_values;
DROP POLICY IF EXISTS cfv_delete ON public.custom_field_values;
CREATE POLICY cfv_select ON public.custom_field_values FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish')) AND public.can_view_account(account_id));
CREATE POLICY cfv_insert ON public.custom_field_values FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_setup(workspace_id) AND public.can_view_account(account_id));
CREATE POLICY cfv_update ON public.custom_field_values FOR UPDATE TO authenticated
  USING (public.can_manage_setup(workspace_id) AND public.can_view_account(account_id))
  WITH CHECK (public.can_manage_setup(workspace_id) AND public.can_view_account(account_id));
CREATE POLICY cfv_delete ON public.custom_field_values FOR DELETE TO authenticated
  USING (public.can_manage_setup(workspace_id) AND public.can_view_account(account_id));
REVOKE ALL ON public.custom_fields, public.custom_field_values FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.custom_fields, public.custom_field_values TO authenticated;
GRANT INSERT (workspace_id, key) ON public.custom_fields TO authenticated;
GRANT UPDATE (key) ON public.custom_fields TO authenticated;
GRANT INSERT (field_id, workspace_id, account_id, value) ON public.custom_field_values TO authenticated;
GRANT UPDATE (value) ON public.custom_field_values TO authenticated;
GRANT ALL ON public.custom_fields, public.custom_field_values TO service_role;

-- ============================================================
-- MENTION GROUPS
-- ============================================================
-- {"instagram": ["@a", "@b"], "x": ["@c"]}: lower-case network names, up to 50 handles of 1-100 characters, no spaces.
CREATE OR REPLACE FUNCTION public.mention_handles_valid(p jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE k text; v jsonb; h jsonb;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN false; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(p) LOOP
    IF k !~ '^[a-z][a-z0-9_]{0,29}$' OR jsonb_typeof(v) <> 'array' OR jsonb_array_length(v) > 50 THEN RETURN false; END IF;
    FOR h IN SELECT * FROM jsonb_array_elements(v) LOOP
      IF jsonb_typeof(h) <> 'string' OR (h #>> '{}') !~ '^[^[:space:]]{1,100}$' THEN RETURN false; END IF;
    END LOOP;
  END LOOP;
  RETURN true;
END;
$$;
CREATE TABLE IF NOT EXISTS public.mention_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  handles jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (public.mention_handles_valid(handles)),
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mention_groups_name_idx ON public.mention_groups (workspace_id, lower(name));

CREATE OR REPLACE FUNCTION public.check_mention_group()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM mention_groups g WHERE g.workspace_id = NEW.workspace_id) >= 200 THEN
    RAISE EXCEPTION 'There are 200 mention groups. Delete one first';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_mention_group_trg BEFORE INSERT OR UPDATE ON public.mention_groups
  FOR EACH ROW EXECUTE FUNCTION public.check_mention_group();

ALTER TABLE public.mention_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mg_select ON public.mention_groups;
DROP POLICY IF EXISTS mg_insert ON public.mention_groups;
DROP POLICY IF EXISTS mg_update ON public.mention_groups;
DROP POLICY IF EXISTS mg_delete ON public.mention_groups;
CREATE POLICY mg_select ON public.mention_groups FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY mg_insert ON public.mention_groups FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_setup(workspace_id));
CREATE POLICY mg_update ON public.mention_groups FOR UPDATE TO authenticated
  USING (public.can_manage_setup(workspace_id)) WITH CHECK (public.can_manage_setup(workspace_id));
CREATE POLICY mg_delete ON public.mention_groups FOR DELETE TO authenticated
  USING (public.can_manage_setup(workspace_id));
REVOKE ALL ON public.mention_groups FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.mention_groups TO authenticated;
GRANT INSERT (workspace_id, name, handles) ON public.mention_groups TO authenticated;
GRANT UPDATE (name, handles) ON public.mention_groups TO authenticated;
GRANT ALL ON public.mention_groups TO service_role;

-- ============================================================
-- POST TAGS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.post_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  colour text NOT NULL DEFAULT '#3b82f6' CHECK (colour ~ '^#[0-9a-fA-F]{6}$'),
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS post_tags_name_idx ON public.post_tags (workspace_id, lower(name));
CREATE TABLE IF NOT EXISTS public.post_tag_links (
  post_id uuid NOT NULL REFERENCES public.publishing_posts(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.post_tags(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);
CREATE INDEX IF NOT EXISTS post_tag_links_tag_idx ON public.post_tag_links (tag_id);

CREATE OR REPLACE FUNCTION public.check_post_tag()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM post_tags t WHERE t.workspace_id = NEW.workspace_id) >= 200 THEN
    RAISE EXCEPTION 'There are 200 tags. Delete one first';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_post_tag_trg BEFORE INSERT OR UPDATE ON public.post_tags
  FOR EACH ROW EXECUTE FUNCTION public.check_post_tag();

CREATE OR REPLACE FUNCTION public.check_post_tag_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM post_tags t WHERE t.id = NEW.tag_id AND t.workspace_id = NEW.workspace_id)
     OR NOT EXISTS (SELECT 1 FROM publishing_posts p WHERE p.id = NEW.post_id AND p.workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'This tag or post belongs to another workspace';
  END IF;
  IF (SELECT count(*) FROM post_tag_links l WHERE l.post_id = NEW.post_id) >= 10 THEN
    RAISE EXCEPTION 'A post can have 10 tags at most';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_post_tag_link_trg BEFORE INSERT ON public.post_tag_links
  FOR EACH ROW EXECUTE FUNCTION public.check_post_tag_link();

ALTER TABLE public.post_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_tag_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pt_select ON public.post_tags;
DROP POLICY IF EXISTS pt_insert ON public.post_tags;
DROP POLICY IF EXISTS pt_update ON public.post_tags;
DROP POLICY IF EXISTS pt_delete ON public.post_tags;
CREATE POLICY pt_select ON public.post_tags FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY pt_insert ON public.post_tags FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_setup(workspace_id));
CREATE POLICY pt_update ON public.post_tags FOR UPDATE TO authenticated
  USING (public.can_manage_setup(workspace_id)) WITH CHECK (public.can_manage_setup(workspace_id));
CREATE POLICY pt_delete ON public.post_tags FOR DELETE TO authenticated
  USING (public.can_manage_setup(workspace_id));
DROP POLICY IF EXISTS ptl_select ON public.post_tag_links;
DROP POLICY IF EXISTS ptl_insert ON public.post_tag_links;
DROP POLICY IF EXISTS ptl_delete ON public.post_tag_links;
CREATE POLICY ptl_select ON public.post_tag_links FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish'))
    AND EXISTS (SELECT 1 FROM public.publishing_posts p WHERE p.id = post_id));
CREATE POLICY ptl_insert ON public.post_tag_links FOR INSERT TO authenticated
  WITH CHECK (workspace_id IN (SELECT public.my_workspaces('publish'))
    AND EXISTS (SELECT 1 FROM public.publishing_posts p WHERE p.id = post_id AND p.user_id = auth.uid()));
CREATE POLICY ptl_delete ON public.post_tag_links FOR DELETE TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish'))
    AND EXISTS (SELECT 1 FROM public.publishing_posts p WHERE p.id = post_id AND p.user_id = auth.uid()));
REVOKE ALL ON public.post_tags, public.post_tag_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.post_tags, public.post_tag_links TO authenticated;
GRANT INSERT (workspace_id, name, colour) ON public.post_tags TO authenticated;
GRANT UPDATE (name, colour) ON public.post_tags TO authenticated;
GRANT INSERT (post_id, tag_id, workspace_id) ON public.post_tag_links TO authenticated;
GRANT ALL ON public.post_tags, public.post_tag_links TO service_role;

-- ============================================================
-- ALL POSTS LIST: filter by tag. Same rules as the version without tags, plus p_tag_ids and tag_ids in each row.
-- ============================================================
CREATE OR REPLACE FUNCTION public.list_workspace_posts(
  p_workspace_id uuid, p_state text, p_account_ids uuid[], p_group_ids uuid[], p_platforms text[], p_author_id uuid,
  p_from timestamptz, p_to timestamptz, p_search text, p_limit int, p_offset int, p_tag_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_state text := coalesce(nullif(p_state, ''), 'all');
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_approves boolean := public.has_workspace_permission(p_workspace_id, v_uid, 'approve_posts');
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_workspace_permission(p_workspace_id, v_uid, 'publish') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF v_state NOT IN ('all', 'draft', 'waiting', 'scheduled', 'published', 'failed', 'rejected') THEN
    RAISE EXCEPTION 'Unknown status';
  END IF;

  WITH usable AS MATERIALIZED (
    SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v
  ), in_groups AS MATERIALIZED (
    SELECT DISTINCT gm.account_id FROM public.reachable_groups(p_workspace_id, v_uid) g
    JOIN account_group_members gm ON gm.group_id = g.group_id
    WHERE g.group_id = ANY (p_group_ids)
  ), matching AS MATERIALIZED (
    SELECT p.id, u.account_id AS seen_account,
      CASE WHEN p.status IN ('scheduled', 'queued', 'publishing') THEN 'scheduled'
           WHEN p.status IN ('published', 'failed', 'cancelled') THEN p.status
           WHEN p.approval_status = 'pending' THEN 'waiting'
           WHEN p.approval_status = 'rejected' THEN 'rejected'
           ELSE 'draft' END AS state,
      t.moment
    FROM publishing_posts p
    LEFT JOIN usable u ON u.account_id = p.social_account_id
    CROSS JOIN LATERAL (SELECT CASE WHEN p.status = 'published' THEN coalesce(p.published_at, p.created_at)
                                    ELSE coalesce(p.scheduled_at, p.created_at) END AS moment) t
    WHERE ((p.user_id = v_uid AND (p.workspace_id = p_workspace_id OR p.workspace_id IS NULL))
        OR (p.workspace_id = p_workspace_id AND u.account_id IS NOT NULL
            AND (p.status NOT IN ('draft', 'cancelled') OR (p.status = 'draft' AND v_approves AND p.approval_status = 'pending'))))
      AND (coalesce(cardinality(p_account_ids), 0) = 0 OR u.account_id = ANY (p_account_ids))
      AND (coalesce(cardinality(p_group_ids), 0) = 0 OR u.account_id IN (SELECT g.account_id FROM in_groups g))
      AND (coalesce(cardinality(p_platforms), 0) = 0 OR p.platform = ANY (p_platforms))
      AND (p_author_id IS NULL OR p.user_id = p_author_id)
      AND (p_from IS NULL OR t.moment >= p_from)
      AND (p_to IS NULL OR t.moment < p_to)
      -- strpos has no wildcards, so % and _ in the search are ordinary characters.
      AND (v_search = '' OR strpos(lower(p.content), v_search) > 0 OR strpos(lower(coalesce(p.title, '')), v_search) > 0)
      AND (coalesce(cardinality(p_tag_ids), 0) = 0 OR EXISTS (SELECT 1 FROM post_tag_links l WHERE l.post_id = p.id AND l.tag_id = ANY (p_tag_ids)))
  ), page AS MATERIALIZED (
    -- Scheduled: the next one first. Everything else: the newest first.
    SELECT m.id, m.seen_account, m.state,
      row_number() OVER (ORDER BY CASE WHEN v_state = 'scheduled' THEN m.moment END, m.moment DESC, m.id) AS n
    FROM matching m WHERE v_state = 'all' OR m.state = v_state
    ORDER BY n LIMIT greatest(1, least(coalesce(p_limit, 50), 200)) OFFSET greatest(0, coalesce(p_offset, 0))
  )
  SELECT jsonb_build_object(
    'counts', (SELECT jsonb_build_object('all', count(*),
        'draft', count(*) FILTER (WHERE m.state = 'draft'), 'waiting', count(*) FILTER (WHERE m.state = 'waiting'),
        'scheduled', count(*) FILTER (WHERE m.state = 'scheduled'), 'published', count(*) FILTER (WHERE m.state = 'published'),
        'failed', count(*) FILTER (WHERE m.state = 'failed'), 'rejected', count(*) FILTER (WHERE m.state = 'rejected'))
      FROM matching m),
    'posts', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'state', g.state, 'status', p.status, 'is_mine', p.user_id = v_uid,
        'author_id', p.user_id, 'author_name', nullif(up.full_name, ''),
        'account_id', g.seen_account, 'account_name', coalesce(nullif(a.account_display_name, ''), a.account_username),
        'platform', p.platform, 'title', left(p.title, 300), 'content', left(p.content, 300),
        'approval_status', p.approval_status, 'approval_note', p.approval_note,
        'scheduled_at', p.scheduled_at, 'published_at', p.published_at, 'created_at', p.created_at,
        'permalink', nullif(p.external_permalink, ''), 'error_message', nullif(p.error_message, ''),
        'tag_ids', coalesce((SELECT jsonb_agg(l.tag_id) FROM post_tag_links l WHERE l.post_id = p.id), '[]'::jsonb)) ORDER BY g.n)
      FROM page g
      JOIN publishing_posts p ON p.id = g.id
      LEFT JOIN users_profile up ON up.id = p.user_id
      LEFT JOIN social_accounts a ON a.id = g.seen_account), '[]'::jsonb))
  INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.list_workspace_posts(uuid, text, uuid[], uuid[], text[], uuid, timestamptz, timestamptz, text, int, int, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_workspace_posts(uuid, text, uuid[], uuid[], text[], uuid, timestamptz, timestamptz, text, int, int, uuid[]) TO authenticated, service_role;
