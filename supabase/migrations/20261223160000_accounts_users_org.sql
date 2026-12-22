/*
  # Accounts table, users list and organization profile (ADR-022)

  - list_accounts_table: the accounts list of ADR-007 with team-member and client counts, a client filter and
    sorting in the database, so pages of 50 stay right with thousands of accounts.
  - account_people / set_account_people: owner and admins see and change who is assigned to one account.
  - list_workspace_users: the users list with role, number of accounts, search, role filter and sort.
  - workspace_account_usage: accounts used against the plan limit of the workspace owner.
  - workspaces.business_type and company_size for the organization profile.

  Additive and idempotent. No existing row is changed. Rules of ADR-007 stay in their functions.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- ORGANIZATION PROFILE
-- ============================================================
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS business_type text,
  ADD COLUMN IF NOT EXISTS company_size text;
ALTER TABLE public.workspaces DROP CONSTRAINT IF EXISTS workspaces_business_type_check;
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_business_type_check CHECK (
  business_type IS NULL OR business_type IN ('agency', 'small_business', 'enterprise', 'freelancer', 'creator', 'nonprofit', 'other'));
ALTER TABLE public.workspaces DROP CONSTRAINT IF EXISTS workspaces_company_size_check;
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_company_size_check CHECK (
  company_size IS NULL OR company_size IN ('1', '2-10', '11-50', '51-200', '201-500', '501-1000', '1000+'));
-- Updates still pass the workspace_update policy: owner and admins only.
GRANT SELECT (business_type, company_size), UPDATE (business_type, company_size) ON public.workspaces TO authenticated;

-- ============================================================
-- RULES (internal)
-- ============================================================
-- Who reaches each shared account of the workspace and how: active managers, content schedulers and clients
-- (never the owner or admins, who reach every shared account). NULL ids = every shared account.
CREATE OR REPLACE FUNCTION public.account_access_rows(p_workspace_id uuid, p_account_ids uuid[])
RETURNS TABLE (account_id uuid, user_id uuid, role text, direct boolean, via_group boolean, connector boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.account_id, u.user_id, m.role,
    bool_or(u.kind = 'direct'), bool_or(u.kind = 'group'), bool_or(u.kind = 'connector')
  FROM (
    SELECT x.account_id, x.user_id, 'direct' AS kind FROM member_account_access x WHERE x.workspace_id = p_workspace_id
    UNION ALL
    SELECT gm.account_id, x.user_id, 'group' FROM member_group_access x
    JOIN account_groups g ON g.id = x.group_id AND g.workspace_id = p_workspace_id
    JOIN account_group_members gm ON gm.group_id = g.id
    WHERE x.workspace_id = p_workspace_id
    UNION ALL
    SELECT a.id, a.user_id, 'connector' FROM social_accounts a WHERE a.workspace_id = p_workspace_id
  ) u
  JOIN social_accounts a ON a.id = u.account_id AND a.workspace_id = p_workspace_id
  JOIN workspace_members m ON m.workspace_id = p_workspace_id AND m.user_id = u.user_id AND m.status = 'active'
    AND m.role IN ('manager', 'content_creator', 'client')
  JOIN workspaces w ON w.id = p_workspace_id AND w.owner_id <> u.user_id
  WHERE p_account_ids IS NULL OR u.account_id = ANY (p_account_ids)
  GROUP BY u.account_id, u.user_id, m.role;
$$;

-- ============================================================
-- ACCOUNTS TABLE
-- ============================================================
-- p_sort: name, platform, status, connected_by, last_connected, created; team and clients for owner and admins.
-- Anything else sorts by name. p_member_id and p_client_id (accounts that person can use) are for owner and admins.
CREATE OR REPLACE FUNCTION public.list_accounts_table(
  p_workspace_id uuid, p_search text, p_platforms text[], p_group_ids uuid[], p_statuses text[],
  p_member_id uuid, p_client_id uuid, p_sort text, p_desc boolean, p_limit int, p_offset int)
RETURNS TABLE (id uuid, platform text, name text, username text, avatar_url text, profile_url text, connection_status text,
  is_active boolean, is_mine boolean, is_shared boolean, connected_by uuid, connected_by_name text, last_connected_at timestamptz,
  followers bigint, group_ids uuid[], member_count int, team_count int, client_count int, board_name text,
  can_post boolean, can_manage boolean, created_at timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.workspace_role(p_workspace_id, auth.uid());
  v_admin boolean := coalesce(public.workspace_role(p_workspace_id, auth.uid()) IN ('owner', 'admin'), false);
  v_publish boolean := public.has_workspace_permission(p_workspace_id, auth.uid(), 'publish');
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_desc boolean := coalesce(p_desc, false);
  v_sort text;
  v_limit int := greatest(1, least(coalesce(p_limit, 1000), 1000));
  v_offset int := greatest(0, coalesce(p_offset, 0));
BEGIN
  IF v_uid IS NULL OR v_role IS NULL OR ((p_member_id IS NOT NULL OR p_client_id IS NOT NULL) AND NOT v_admin) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  v_sort := CASE
    WHEN p_sort IN ('name', 'platform', 'status', 'connected_by', 'last_connected', 'created') THEN p_sort
    WHEN p_sort IN ('team', 'clients') AND v_admin THEN p_sort
    ELSE 'name' END;
  IF v_sort IS DISTINCT FROM p_sort THEN v_desc := false; END IF; -- a sort that is not allowed gives name A to Z

  RETURN QUERY
  WITH matching AS MATERIALIZED (
    SELECT a.id AS aid, a.platform AS plat, coalesce(nullif(a.account_display_name, ''), a.account_username) AS label,
      a.account_username AS uname, a.account_avatar_url AS avatar, a.profile_url AS purl, a.connection_status AS st,
      a.is_active AS active, a.user_id AS owner_uid, a.workspace_id AS ws, coalesce(a.last_connected_by, a.user_id) AS by_uid,
      a.last_connected_at AS lca, a.extra_data AS extra, a.created_at AS cat
    FROM social_accounts a
    WHERE a.id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)
      -- strpos has no wildcards, so % and _ in the search are ordinary characters.
      AND (v_search = '' OR strpos(lower(a.account_display_name), v_search) > 0 OR strpos(lower(a.account_username), v_search) > 0)
      AND (coalesce(cardinality(p_platforms), 0) = 0 OR a.platform = ANY (p_platforms))
      AND (coalesce(cardinality(p_statuses), 0) = 0 OR a.connection_status = ANY (p_statuses))
      AND (coalesce(cardinality(p_group_ids), 0) = 0 OR a.id IN (
        SELECT gm.account_id FROM account_group_members gm JOIN account_groups g ON g.id = gm.group_id
        WHERE g.workspace_id = p_workspace_id AND g.id = ANY (p_group_ids)))
      AND (p_member_id IS NULL OR a.id IN (SELECT s.account_id FROM public.usable_shared_accounts(p_workspace_id, p_member_id, NULL) s))
      AND (p_client_id IS NULL OR a.id IN (SELECT s.account_id FROM public.usable_shared_accounts(p_workspace_id, p_client_id, NULL) s))
  ), counts AS MATERIALIZED (
    SELECT r.account_id, count(*) FILTER (WHERE r.role <> 'client')::int AS team_n, count(*) FILTER (WHERE r.role = 'client')::int AS client_n
    FROM public.account_access_rows(p_workspace_id, ARRAY(SELECT m.aid FROM matching m WHERE m.ws IS NOT NULL)) r
    WHERE v_admin
    GROUP BY r.account_id
  ), ranked AS MATERIALIZED (
    SELECT m.*, nullif(up.full_name, '') AS by_name,
      CASE WHEN v_admin AND m.ws IS NOT NULL THEN coalesce(c.team_n, 0) END AS teams,
      CASE WHEN v_admin AND m.ws IS NOT NULL THEN coalesce(c.client_n, 0) END AS clients,
      count(*) OVER () AS total
    FROM matching m
    LEFT JOIN counts c ON c.account_id = m.aid
    LEFT JOIN users_profile up ON up.id = m.by_uid
  ), ordered AS MATERIALIZED (
    SELECT r.*, row_number() OVER (ORDER BY
      CASE WHEN NOT v_desc THEN k.t END ASC NULLS LAST, CASE WHEN v_desc THEN k.t END DESC NULLS LAST,
      CASE WHEN NOT v_desc THEN k.n END ASC NULLS LAST, CASE WHEN v_desc THEN k.n END DESC NULLS LAST,
      lower(r.label), r.aid) AS rn
    FROM ranked r
    CROSS JOIN LATERAL (SELECT
      CASE v_sort WHEN 'name' THEN lower(r.label) WHEN 'platform' THEN r.plat WHEN 'status' THEN r.st
        WHEN 'connected_by' THEN lower(r.by_name) END AS t,
      CASE v_sort WHEN 'team' THEN r.teams::numeric WHEN 'clients' THEN r.clients::numeric
        WHEN 'last_connected' THEN extract(epoch FROM coalesce(r.lca, r.cat))
        WHEN 'created' THEN extract(epoch FROM r.cat) END AS n) k
  ), page AS MATERIALIZED (
    SELECT * FROM ordered o WHERE o.rn > v_offset AND o.rn <= v_offset + v_limit
  ), in_groups AS MATERIALIZED (
    SELECT gm.account_id, array_agg(g.id ORDER BY lower(g.name), g.id) AS ids
    FROM account_groups g JOIN account_group_members gm ON gm.group_id = g.id
    WHERE g.workspace_id = p_workspace_id AND v_role <> 'client' AND gm.account_id IN (SELECT p.aid FROM page p)
    GROUP BY gm.account_id
  )
  SELECT p.aid, p.plat, p.label, p.uname, p.avatar, p.purl, p.st, p.active, p.owner_uid = v_uid, p.ws IS NOT NULL,
    p.by_uid, p.by_name, p.lca, am.followers, coalesce(ig.ids, '{}'),
    p.teams + p.clients, p.teams, p.clients,
    CASE WHEN p.plat = 'pinterest' THEN p.extra->>'default_board_name' END,
    p.ws IS NULL OR v_publish,
    p.aid IN (SELECT x.account_id FROM public.managed_accounts(p_workspace_id, v_uid, NULL) x),
    p.cat, p.total
  FROM page p
  LEFT JOIN account_metrics am ON am.account_id = p.aid
  LEFT JOIN in_groups ig ON ig.account_id = p.aid
  ORDER BY p.rn;
END;
$$;

-- People of one kind ('team' = managers and content schedulers, 'client') and how they reach a shared account.
-- People with access come first.
CREATE OR REPLACE FUNCTION public.account_people(p_workspace_id uuid, p_account_id uuid, p_kind text, p_limit int, p_offset int)
RETURNS TABLE (user_id uuid, name text, email text, avatar_url text, role text,
  direct boolean, via_group boolean, is_connector boolean, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_roles text[] := CASE p_kind WHEN 'team' THEN ARRAY['manager', 'content_creator'] WHEN 'client' THEN ARRAY['client'] END;
BEGIN
  IF v_uid IS NULL OR v_roles IS NULL OR coalesce(public.workspace_role(p_workspace_id, v_uid) NOT IN ('owner', 'admin'), true) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM social_accounts a WHERE a.id = p_account_id AND a.workspace_id = p_workspace_id) THEN
    RAISE EXCEPTION 'Share this account with the team first';
  END IF;
  RETURN QUERY
  WITH access AS MATERIALIZED (
    SELECT r.user_id AS uid, r.direct AS d, r.via_group AS g, r.connector AS c
    FROM public.account_access_rows(p_workspace_id, ARRAY[p_account_id]) r
  ), people AS (
    SELECT m.user_id AS uid, m.role AS r, coalesce(x.d, false) AS d, coalesce(x.g, false) AS g, coalesce(x.c, false) AS c
    FROM workspace_members m
    JOIN workspaces w ON w.id = m.workspace_id AND w.owner_id <> m.user_id
    LEFT JOIN access x ON x.uid = m.user_id
    WHERE m.workspace_id = p_workspace_id AND m.status = 'active' AND m.user_id IS NOT NULL AND m.role = ANY (v_roles)
  )
  SELECT p.uid, nullif(up.full_name, ''), up.email, up.avatar_url, p.r, p.d, p.g, p.c, count(*) OVER ()
  FROM people p
  LEFT JOIN users_profile up ON up.id = p.uid
  ORDER BY (p.d OR p.g OR p.c) DESC, lower(coalesce(nullif(up.full_name, ''), up.email, '')), p.uid
  LIMIT greatest(1, least(coalesce(p_limit, 1000), 1000)) OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

-- Replaces the direct assignments of one kind of people to one shared account. Group access and the person
-- who connected it are not changed. Suspended members keep their assignments. Returns how many are assigned.
CREATE OR REPLACE FUNCTION public.set_account_people(p_workspace_id uuid, p_account_id uuid, p_kind text, p_user_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_roles text[] := CASE p_kind WHEN 'team' THEN ARRAY['manager', 'content_creator'] WHEN 'client' THEN ARRAY['client'] END;
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_user_ids, '{}'::uuid[])) x WHERE x IS NOT NULL);
BEGIN
  IF v_uid IS NULL OR v_roles IS NULL OR coalesce(public.workspace_role(p_workspace_id, v_uid) NOT IN ('owner', 'admin'), true) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF cardinality(v_ids) > 1000 THEN
    RAISE EXCEPTION 'Choose at most 1000 people';
  END IF;
  PERFORM 1 FROM social_accounts a WHERE a.id = p_account_id AND a.workspace_id = p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Share this account with the team first';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_ids) x
    WHERE NOT EXISTS (SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
                      WHERE m.workspace_id = p_workspace_id AND m.user_id = x AND m.status = 'active'
                        AND m.role = ANY (v_roles) AND w.owner_id <> x)
  ) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  DELETE FROM member_account_access x
  USING workspace_members m
  WHERE x.workspace_id = p_workspace_id AND x.account_id = p_account_id
    AND m.workspace_id = p_workspace_id AND m.user_id = x.user_id AND m.status = 'active' AND m.role = ANY (v_roles)
    AND NOT (x.user_id = ANY (v_ids));
  INSERT INTO member_account_access (workspace_id, user_id, account_id, added_by)
  SELECT p_workspace_id, x, p_account_id, v_uid FROM unnest(v_ids) x
  ON CONFLICT DO NOTHING;
  RETURN cardinality(v_ids);
END;
$$;

-- ============================================================
-- USERS
-- ============================================================
-- Every member row plus the owner. Role 'owner' for the owner. account_count: shared accounts the person can use
-- (owner and admins: all shared accounts; suspended and pending: 0).
-- p_sort: name, email, role, accounts, joined, status. Owner and admins only.
CREATE OR REPLACE FUNCTION public.list_workspace_users(
  p_workspace_id uuid, p_search text, p_roles text[], p_sort text, p_desc boolean, p_limit int, p_offset int)
RETURNS TABLE (member_id uuid, user_id uuid, name text, email text, avatar_url text, role text, permissions text[],
  status text, joined_at timestamptz, is_owner boolean, account_count int, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_desc boolean := coalesce(p_desc, false);
  v_sort text := CASE WHEN p_sort IN ('name', 'email', 'role', 'accounts', 'joined', 'status') THEN p_sort ELSE 'name' END;
  v_limit int := greatest(1, least(coalesce(p_limit, 1000), 1000));
  v_offset int := greatest(0, coalesce(p_offset, 0));
BEGIN
  IF v_uid IS NULL OR coalesce(public.workspace_role(p_workspace_id, v_uid) NOT IN ('owner', 'admin'), true) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  WITH people AS (
    SELECT m.id AS mid, m.user_id AS uid, CASE WHEN m.user_id = w.owner_id THEN 'owner' ELSE m.role END AS r,
      CASE WHEN m.user_id = w.owner_id THEN '{}'::text[] ELSE m.permissions END AS perms,
      CASE WHEN m.user_id = w.owner_id THEN 'active' ELSE m.status END AS st, m.joined_at AS ja, m.invite_email AS invite
    FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
    WHERE m.workspace_id = p_workspace_id
    UNION ALL
    SELECT NULL::uuid, w.owner_id, 'owner', '{}'::text[], 'active', w.created_at, NULL::text
    FROM workspaces w
    WHERE w.id = p_workspace_id
      AND NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id = w.owner_id)
  ), shared AS (
    SELECT count(*)::int AS n FROM social_accounts a WHERE a.workspace_id = p_workspace_id
  ), counts AS MATERIALIZED (
    SELECT r.user_id AS uid, count(*)::int AS n FROM public.account_access_rows(p_workspace_id, NULL) r GROUP BY r.user_id
  ), listed AS MATERIALIZED (
    SELECT p.*, nullif(up.full_name, '') AS nm, coalesce(up.email, p.invite) AS em, up.avatar_url AS av,
      CASE WHEN p.r IN ('owner', 'admin') AND p.st = 'active' THEN (SELECT s.n FROM shared s) ELSE coalesce(c.n, 0) END AS acc,
      count(*) OVER () AS total
    FROM people p
    LEFT JOIN users_profile up ON up.id = p.uid
    LEFT JOIN counts c ON c.uid = p.uid
    WHERE (v_search = '' OR strpos(lower(coalesce(up.full_name, '')), v_search) > 0
           OR strpos(lower(coalesce(up.email, p.invite, '')), v_search) > 0)
      AND (coalesce(cardinality(p_roles), 0) = 0 OR p.r = ANY (p_roles))
  ), ordered AS MATERIALIZED (
    SELECT x.*, row_number() OVER (ORDER BY
      CASE WHEN NOT v_desc THEN k.t END ASC NULLS LAST, CASE WHEN v_desc THEN k.t END DESC NULLS LAST,
      CASE WHEN NOT v_desc THEN k.n END ASC NULLS LAST, CASE WHEN v_desc THEN k.n END DESC NULLS LAST,
      lower(coalesce(x.nm, x.em, '')), x.uid) AS rn
    FROM listed x
    CROSS JOIN LATERAL (SELECT
      CASE v_sort WHEN 'name' THEN lower(coalesce(x.nm, x.em)) WHEN 'email' THEN lower(x.em) WHEN 'status' THEN x.st END AS t,
      CASE v_sort WHEN 'role' THEN array_position(ARRAY['owner', 'admin', 'manager', 'content_creator', 'client'], x.r)::numeric
        WHEN 'accounts' THEN x.acc::numeric WHEN 'joined' THEN extract(epoch FROM x.ja) END AS n) k
  )
  SELECT o.mid, o.uid, o.nm, o.em, o.av, o.r, o.perms, o.st, o.ja, o.r = 'owner', o.acc, o.total
  FROM ordered o
  WHERE o.rn > v_offset AND o.rn <= v_offset + v_limit
  ORDER BY o.rn;
END;
$$;

-- {used, limit, locked}: accounts in the owner's workspaces and the owner's private ones, against the owner's plan.
-- limit NULL = unlimited. Owner and admins only.
CREATE OR REPLACE FUNCTION public.workspace_account_usage(p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner uuid; v_state jsonb; v_limit integer; v_used integer;
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.workspace_role(p_workspace_id, auth.uid()) NOT IN ('owner', 'admin'), true) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT w.owner_id INTO v_owner FROM workspaces w WHERE w.id = p_workspace_id;
  SELECT count(*) INTO v_used FROM social_accounts a
  WHERE a.workspace_id IN (SELECT w.id FROM workspaces w WHERE w.owner_id = v_owner)
     OR (a.workspace_id IS NULL AND a.user_id = v_owner);
  v_state := public.own_plan_state(v_owner);
  IF v_state->>'state' = 'locked' THEN
    RETURN jsonb_build_object('used', v_used, 'limit', 0, 'locked', true);
  END IF;
  SELECT l.social_accounts INTO v_limit FROM plan_limits l WHERE l.plan_key = v_state->>'plan';
  IF NOT FOUND THEN -- a trial without a plan gets the smallest plan
    SELECT l.social_accounts INTO v_limit FROM plan_limits l ORDER BY l.sort_order LIMIT 1;
  END IF;
  RETURN jsonb_build_object('used', v_used, 'limit', v_limit, 'locked', false);
END;
$$;

-- ============================================================
-- GRANTS
-- ============================================================
REVOKE ALL ON FUNCTION public.account_access_rows(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_access_rows(uuid, uuid[]) TO service_role;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'list_accounts_table(uuid, text, text[], uuid[], text[], uuid, uuid, text, boolean, int, int)',
    'account_people(uuid, uuid, text, int, int)',
    'set_account_people(uuid, uuid, text, uuid[])',
    'list_workspace_users(uuid, text, text[], text, boolean, int, int)',
    'workspace_account_usage(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
