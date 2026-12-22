/*
  # RSS feeds (ADR-019, task T-440)

  - rss_feeds: one feed per workspace and address. Mode 'review' puts new items in Feed Content,
    'auto_queue' also adds each new item to the queue of every chosen account (and of the accounts of the
    chosen group): the next free time of the account's queue template (ADR-018).
    Needs 20261223120000_queue_templates.sql first.
  - rss_feed_items: the items read, unique per feed by guid (or link), and skipped when the link is already there.
  - Only the server writes. Members read through list_rss_feeds and list_rss_items.
    Managing feeds and items needs the 'publish' right in the workspace.
  - The RSS feed limit of the workspace owner's plan (plan_limits.rss_feeds, ADR-014) is counted over all
    workspaces of that owner and checked in add_rss_feed under a lock.
  - Adding a feed goes through the rss-fetch function, which checks the address and reads the feed first
    (add_rss_feed is server-only). Items found when a feed is added in auto mode are kept as 'skipped'.
  - invoke_rss_fetch + pg_cron: every 30 minutes, with the secret from Vault, like invoke_sync_metrics.
    Needs one more Vault entry (cron_secret is already there):
      select vault.create_secret('https://<ref>.supabase.co/functions/v1/rss-fetch', 'rss_fetch_url');

  Additive and idempotent. No existing row is changed.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- TABLES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.rss_feeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  url text NOT NULL CHECK (url ~ '^https?://' AND length(url) <= 2000),
  site_url text CHECK (site_url IS NULL OR (site_url ~ '^https?://' AND length(site_url) <= 2000)),
  mode text NOT NULL DEFAULT 'review' CHECK (mode IN ('review', 'auto_queue')),
  account_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(account_ids) <= 50),
  group_id uuid REFERENCES public.account_groups(id) ON DELETE SET NULL,
  is_paused boolean NOT NULL DEFAULT false,
  next_fetch_at timestamptz NOT NULL DEFAULT now(),
  last_fetched_at timestamptz,
  last_error text,
  error_count integer NOT NULL DEFAULT 0,
  etag text,
  last_modified text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, url)
);
CREATE INDEX IF NOT EXISTS rss_feeds_due_idx ON public.rss_feeds (next_fetch_at) WHERE NOT is_paused;

CREATE TABLE IF NOT EXISTS public.rss_feed_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feed_id uuid NOT NULL REFERENCES public.rss_feeds(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  guid text NOT NULL CHECK (length(guid) BETWEEN 1 AND 500),
  title text NOT NULL,
  link text CHECK (link IS NULL OR link ~ '^https?://'),
  summary text,
  image_url text CHECK (image_url IS NULL OR image_url ~ '^https?://'),
  published_at timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  sort_at timestamptz GENERATED ALWAYS AS (coalesce(published_at, fetched_at)) STORED,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'used', 'dismissed', 'queued', 'skipped')),
  note text, -- why automatic posting did not queue the item
  UNIQUE (feed_id, guid)
);
CREATE INDEX IF NOT EXISTS rss_feed_items_list_idx ON public.rss_feed_items (workspace_id, status, sort_at DESC);
CREATE INDEX IF NOT EXISTS rss_feed_items_link_idx ON public.rss_feed_items (feed_id, link);

ALTER TABLE public.rss_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rss_feed_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rss_feeds, public.rss_feed_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rss_feeds, public.rss_feed_items TO service_role;

-- ============================================================
-- RULES (internal)
-- ============================================================
-- {used, limit, locked} for the owner of the workspace. limit NULL = unlimited.
CREATE OR REPLACE FUNCTION public.rss_feed_quota_for(p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner uuid; v_state jsonb; v_limit integer; v_used integer;
BEGIN
  SELECT owner_id INTO v_owner FROM workspaces WHERE id = p_workspace_id;
  IF v_owner IS NULL THEN RETURN NULL; END IF;
  SELECT count(*) INTO v_used FROM rss_feeds f JOIN workspaces w ON w.id = f.workspace_id WHERE w.owner_id = v_owner;
  v_state := public.own_plan_state(v_owner);
  IF v_state->>'state' = 'locked' THEN
    RETURN jsonb_build_object('used', v_used, 'limit', 0, 'locked', true);
  END IF;
  SELECT l.rss_feeds INTO v_limit FROM plan_limits l WHERE l.plan_key = v_state->>'plan';
  IF NOT FOUND THEN -- a trial without a plan gets the smallest plan
    SELECT l.rss_feeds INTO v_limit FROM plan_limits l ORDER BY l.sort_order LIMIT 1;
  END IF;
  RETURN jsonb_build_object('used', v_used, 'limit', v_limit, 'locked', false);
END $$;

-- Why this person may not use these settings for a feed of this workspace. NULL = allowed.
CREATE OR REPLACE FUNCTION public.rss_targets_refusal(
  p_user_id uuid, p_workspace_id uuid, p_mode text, p_account_ids uuid[], p_group_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN p_user_id IS NULL OR NOT public.has_workspace_permission(p_workspace_id, p_user_id, 'publish') THEN 'Not allowed'
    WHEN p_mode IS NULL OR p_mode NOT IN ('review', 'auto_queue') THEN 'Choose how new items are used'
    WHEN cardinality(coalesce(p_account_ids, '{}')) > 50 THEN 'Choose at most 50 accounts'
    WHEN EXISTS (SELECT 1 FROM unnest(coalesce(p_account_ids, '{}')) x
                 WHERE x IS NULL OR public.post_target_refusal(p_user_id, p_workspace_id, x) IS NOT NULL)
      THEN 'You cannot post to one of the chosen accounts'
    WHEN p_group_id IS NOT NULL AND p_group_id NOT IN (SELECT g.group_id FROM public.reachable_groups(p_workspace_id, p_user_id) g)
      THEN 'You cannot use this group'
  END;
$$;

-- Server check before the feed is read, so a refused request does not fetch anything.
CREATE OR REPLACE FUNCTION public.rss_feed_add_refusal(
  p_user_id uuid, p_workspace_id uuid, p_url text, p_mode text, p_account_ids uuid[], p_group_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_refusal text := public.rss_targets_refusal(p_user_id, p_workspace_id, p_mode, p_account_ids, p_group_id);
  v_quota jsonb;
BEGIN
  IF v_refusal IS NOT NULL THEN RETURN v_refusal; END IF;
  IF p_mode = 'auto_queue' AND cardinality(coalesce(p_account_ids, '{}')) = 0 AND p_group_id IS NULL THEN
    RETURN 'Choose at least one account or group for automatic posting';
  END IF;
  IF EXISTS (SELECT 1 FROM rss_feeds WHERE workspace_id = p_workspace_id AND url = p_url) THEN
    RETURN 'This feed is already added';
  END IF;
  v_quota := public.rss_feed_quota_for(p_workspace_id);
  IF v_quota IS NULL THEN RETURN 'Not allowed'; END IF;
  IF (v_quota->>'locked')::boolean THEN
    RETURN 'The free trial of this workspace has ended. Choose a plan to add feeds.';
  END IF;
  IF v_quota->>'limit' IS NOT NULL AND (v_quota->>'used')::int >= (v_quota->>'limit')::int THEN
    RETURN format('Your plan allows %s RSS feeds. Remove a feed or choose a bigger plan.', v_quota->>'limit');
  END IF;
  RETURN NULL;
END $$;

-- Saves new items. Skips an item whose guid or link the feed already has. Returns the new ids.
CREATE OR REPLACE FUNCTION public.rss_insert_items(p_feed_id uuid, p_workspace_id uuid, p_items jsonb, p_status text)
RETURNS SETOF uuid LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO rss_feed_items (feed_id, workspace_id, guid, title, link, summary, image_url, published_at, status)
  SELECT p_feed_id, p_workspace_id, x.guid, x.title, x.link, x.summary, x.image_url, x.published_at, p_status
  FROM (
    SELECT DISTINCT ON (coalesce(link, guid)) *
    FROM (
      SELECT left(btrim(r.guid), 500) AS guid,
             left(coalesce(nullif(btrim(r.title), ''), 'Untitled'), 300) AS title,
             CASE WHEN r.link ~ '^https?://' AND length(r.link) <= 2000 THEN r.link END AS link,
             left(r.summary, 500) AS summary,
             CASE WHEN r.image_url ~ '^https?://' AND length(r.image_url) <= 2000 THEN r.image_url END AS image_url,
             CASE WHEN r.published_at > now() THEN now() ELSE r.published_at END AS published_at,
             r.ord
      FROM ROWS FROM (jsonb_to_recordset(CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items ELSE '[]'::jsonb END)
             AS (guid text, title text, link text, summary text, image_url text, published_at timestamptz))
             WITH ORDINALITY AS r(guid, title, link, summary, image_url, published_at, ord)
      WHERE coalesce(btrim(r.guid), '') <> ''
      LIMIT 100
    ) c
    ORDER BY coalesce(link, guid), ord
  ) x
  WHERE NOT EXISTS (SELECT 1 FROM rss_feed_items i WHERE i.feed_id = p_feed_id AND x.link IS NOT NULL AND i.link = x.link)
  ON CONFLICT (feed_id, guid) DO NOTHING
  RETURNING id;
$$;

-- Adds one new item to the queue of every chosen account the feed's creator may still post to:
-- the next free time of the account's queue template (ADR-018). Approval rules apply as in the composer.
-- Returns the number of posts made.
CREATE OR REPLACE FUNCTION public.rss_queue_item(p_item_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_item record; v_feed record; v_owner uuid; v_slot timestamptz; v_needs boolean;
  v_acc record; v_count integer := 0; v_no_slot integer := 0; v_note text; v_content text;
BEGIN
  SELECT * INTO v_item FROM rss_feed_items WHERE id = p_item_id AND status = 'new' FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT * INTO v_feed FROM rss_feeds WHERE id = v_item.feed_id;
  IF v_feed.mode <> 'auto_queue' THEN RETURN 0; END IF;
  SELECT owner_id INTO v_owner FROM workspaces WHERE id = v_feed.workspace_id;

  IF v_feed.created_by IS NULL OR NOT public.has_workspace_permission(v_feed.workspace_id, v_feed.created_by, 'publish') THEN
    v_note := 'The person who added this feed can no longer post here';
  ELSIF public.own_plan_state(v_owner)->>'state' = 'locked' THEN
    v_note := 'The free trial of this workspace has ended';
  ELSE
    v_needs := public.needs_post_approval(v_feed.workspace_id, v_feed.created_by);
    v_content := v_item.title || CASE WHEN v_item.link IS NOT NULL THEN E'\n\n' || v_item.link ELSE '' END;
    FOR v_acc IN
      SELECT a.id, a.platform FROM social_accounts a
      WHERE a.id IN (SELECT unnest(v_feed.account_ids)
                     UNION SELECT gm.account_id FROM account_group_members gm WHERE gm.group_id = v_feed.group_id)
        AND coalesce(a.is_active, true)
        AND public.post_target_refusal(v_feed.created_by, v_feed.workspace_id, a.id) IS NULL
      ORDER BY a.id LIMIT 50
    LOOP
      -- The same lock as requeue_account_posts, so two writers never take one time.
      PERFORM pg_advisory_xact_lock(hashtext(v_acc.id::text));
      v_slot := (SELECT s FROM public.queue_slots_internal(v_acc.id, v_feed.workspace_id, 1, now(), false) s LIMIT 1);
      IF v_slot IS NULL THEN
        v_no_slot := v_no_slot + 1;
        CONTINUE;
      END IF;
      INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, title, link_url,
                                    status, scheduled_at, approval_status, approval_requested_at, queue_template_id)
      VALUES (v_feed.created_by, v_feed.workspace_id, v_acc.id, v_acc.platform, v_content, left(v_item.title, 80), v_item.link,
              CASE WHEN v_needs THEN 'draft' ELSE 'scheduled' END, v_slot,
              CASE WHEN v_needs THEN 'pending' ELSE 'none' END, CASE WHEN v_needs THEN clock_timestamp() END,
              public.account_queue_template(v_acc.id, v_feed.workspace_id));
      v_count := v_count + 1;
    END LOOP;
    v_note := CASE
      WHEN v_count = 0 AND v_no_slot > 0 THEN 'The chosen accounts have no queue times, or none free in the next 8 weeks'
      WHEN v_count = 0 THEN 'None of the chosen accounts can be used'
      WHEN v_no_slot > 0 THEN format('Queued for %s accounts; %s had no free queue time', v_count, v_no_slot)
    END;
  END IF;

  UPDATE rss_feed_items SET status = CASE WHEN v_count > 0 THEN 'queued' ELSE 'new' END, note = v_note WHERE id = p_item_id;
  RETURN v_count;
END $$;

-- ============================================================
-- SERVER FUNCTIONS (rss-fetch)
-- ============================================================
CREATE OR REPLACE FUNCTION public.add_rss_feed(
  p_user_id uuid, p_workspace_id uuid, p_url text, p_name text, p_mode text, p_account_ids uuid[], p_group_id uuid,
  p_site_url text, p_items jsonb, p_etag text, p_last_modified text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner uuid; v_refusal text; v_id uuid; v_name text := left(btrim(coalesce(p_name, '')), 120);
BEGIN
  SELECT owner_id INTO v_owner FROM workspaces WHERE id = p_workspace_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  -- One owner adds one feed at a time, so the limit cannot be passed by two requests at once.
  PERFORM pg_advisory_xact_lock(hashtextextended('rss_feeds:' || v_owner::text, 0));
  v_refusal := public.rss_feed_add_refusal(p_user_id, p_workspace_id, p_url, p_mode, p_account_ids, p_group_id);
  IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal; END IF;
  INSERT INTO rss_feeds (workspace_id, created_by, name, url, site_url, mode, account_ids, group_id,
                         next_fetch_at, last_fetched_at, etag, last_modified)
  VALUES (p_workspace_id, p_user_id, CASE WHEN v_name = '' THEN 'Untitled feed' ELSE v_name END, p_url,
          CASE WHEN p_site_url ~ '^https?://' AND length(p_site_url) <= 2000 THEN p_site_url END,
          p_mode, ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_account_ids, '{}')) x), p_group_id,
          now() + interval '30 minutes', now(), left(p_etag, 200), left(p_last_modified, 100))
  RETURNING id INTO v_id;
  -- In auto mode only items that appear after adding are posted.
  PERFORM public.rss_insert_items(v_id, p_workspace_id, p_items, CASE WHEN p_mode = 'auto_queue' THEN 'skipped' ELSE 'new' END);
  RETURN v_id;
END $$;

-- Feeds due now. Each claimed feed is held for 15 minutes, so a killed run is retried later.
CREATE OR REPLACE FUNCTION public.claim_rss_feeds(p_limit integer)
RETURNS TABLE (id uuid, url text, etag text, last_modified text, error_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT f.id FROM rss_feeds f JOIN workspaces w ON w.id = f.workspace_id
    WHERE NOT f.is_paused AND f.next_fetch_at <= now()
      AND public.own_plan_state(w.owner_id)->>'state' <> 'locked'
    ORDER BY f.next_fetch_at
    LIMIT least(greatest(coalesce(p_limit, 0), 0), 200)
    FOR UPDATE OF f SKIP LOCKED
  )
  UPDATE rss_feeds f SET next_fetch_at = now() + interval '15 minutes'
  FROM due WHERE f.id = due.id
  RETURNING f.id, f.url, f.etag, f.last_modified, f.error_count;
END $$;

-- A good read. p_items NULL = not changed (304). Returns {new, queued}.
CREATE OR REPLACE FUNCTION public.save_rss_fetch(p_feed_id uuid, p_items jsonb, p_etag text, p_last_modified text, p_site_url text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_feed record; v_new uuid[]; v_id uuid; v_queued integer := 0;
BEGIN
  SELECT * INTO v_feed FROM rss_feeds WHERE id = p_feed_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('new', 0, 'queued', 0); END IF;
  UPDATE rss_feeds SET last_fetched_at = now(), next_fetch_at = now() + interval '30 minutes', error_count = 0, last_error = NULL,
    etag = CASE WHEN p_items IS NULL THEN etag ELSE left(p_etag, 200) END,
    last_modified = CASE WHEN p_items IS NULL THEN last_modified ELSE left(p_last_modified, 100) END,
    site_url = coalesce(CASE WHEN p_site_url ~ '^https?://' AND length(p_site_url) <= 2000 THEN p_site_url END, site_url)
  WHERE id = p_feed_id;
  IF p_items IS NULL OR v_feed.is_paused THEN RETURN jsonb_build_object('new', 0, 'queued', 0); END IF;

  v_new := ARRAY(SELECT public.rss_insert_items(p_feed_id, v_feed.workspace_id, p_items, 'new'));
  IF v_feed.mode = 'auto_queue' THEN
    FOR v_id IN SELECT i.id FROM rss_feed_items i WHERE i.id = ANY (v_new) ORDER BY i.sort_at, i.id LOOP
      IF public.rss_queue_item(v_id) > 0 THEN v_queued := v_queued + 1; END IF;
    END LOOP;
  END IF;
  -- Keep the newest 1,000 items of a feed.
  DELETE FROM rss_feed_items WHERE id IN (
    SELECT i.id FROM rss_feed_items i WHERE i.feed_id = p_feed_id ORDER BY i.fetched_at DESC, i.sort_at DESC OFFSET 1000);
  RETURN jsonb_build_object('new', cardinality(v_new), 'queued', v_queued);
END $$;

CREATE OR REPLACE FUNCTION public.rss_feed_failed(p_feed_id uuid, p_error text, p_retry_minutes integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE rss_feeds SET error_count = error_count + 1, last_error = left(coalesce(p_error, 'The feed could not be read'), 200),
    next_fetch_at = now() + make_interval(mins => least(greatest(coalesce(p_retry_minutes, 30), 30), 1440))
  WHERE id = p_feed_id;
$$;

-- ============================================================
-- MEMBER FUNCTIONS
-- ============================================================
CREATE OR REPLACE FUNCTION public.rss_feed_quota(p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN public.rss_feed_quota_for(p_workspace_id)
    || jsonb_build_object('can_manage', public.has_workspace_permission(p_workspace_id, auth.uid(), 'publish'));
END $$;

-- Accounts and the group are shown only when the reader may see them.
CREATE OR REPLACE FUNCTION public.list_rss_feeds(p_workspace_id uuid)
RETURNS TABLE (id uuid, name text, url text, site_url text, mode text, account_ids uuid[], group_id uuid,
               is_paused boolean, last_fetched_at timestamptz, next_fetch_at timestamptz, last_error text,
               error_count integer, new_items bigint, created_at timestamptz, can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_uid uuid := auth.uid(); v_manage boolean; v_groups uuid[];
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  v_manage := public.has_workspace_permission(p_workspace_id, v_uid, 'publish');
  v_groups := ARRAY(SELECT g.group_id FROM public.reachable_groups(p_workspace_id, v_uid) g);
  RETURN QUERY
  SELECT f.id, f.name, f.url, f.site_url, f.mode,
         ARRAY(SELECT x FROM unnest(f.account_ids) x WHERE public.can_use_account(v_uid, x, 'view')),
         CASE WHEN f.group_id = ANY (v_groups) THEN f.group_id END,
         f.is_paused, f.last_fetched_at, f.next_fetch_at, f.last_error, f.error_count,
         (SELECT count(*) FROM rss_feed_items i WHERE i.feed_id = f.id AND i.status = 'new'),
         f.created_at, v_manage
  FROM rss_feeds f
  WHERE f.workspace_id = p_workspace_id
  ORDER BY f.created_at DESC
  LIMIT 1000;
END $$;

-- Accounts and the group the editor cannot see are kept as they were.
CREATE OR REPLACE FUNCTION public.update_rss_feed(
  p_feed_id uuid, p_name text, p_mode text, p_account_ids uuid[], p_group_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid(); v_feed record; v_refusal text; v_hidden uuid[]; v_keep_group boolean;
  v_group uuid; v_accounts uuid[]; v_name text := left(btrim(coalesce(p_name, '')), 120);
BEGIN
  SELECT * INTO v_feed FROM rss_feeds WHERE id = p_feed_id FOR UPDATE;
  IF NOT FOUND OR v_uid IS NULL OR NOT public.has_workspace_permission(v_feed.workspace_id, v_uid, 'publish') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF v_name = '' THEN RAISE EXCEPTION 'Enter a name'; END IF;
  v_hidden := ARRAY(SELECT x FROM unnest(v_feed.account_ids) x WHERE NOT public.can_use_account(v_uid, x, 'view'));
  -- A group the editor cannot see comes back as NULL in list_rss_feeds; NULL then keeps it.
  v_keep_group := v_feed.group_id IS NOT NULL AND (p_group_id IS NULL OR p_group_id = v_feed.group_id)
    AND v_feed.group_id NOT IN (SELECT g.group_id FROM public.reachable_groups(v_feed.workspace_id, v_uid) g);
  v_group := CASE WHEN v_keep_group THEN v_feed.group_id ELSE p_group_id END;
  v_refusal := public.rss_targets_refusal(v_uid, v_feed.workspace_id, p_mode, p_account_ids,
                                          CASE WHEN v_keep_group THEN NULL ELSE p_group_id END);
  IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal; END IF;
  v_accounts := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_account_ids, '{}') || v_hidden) x);
  IF p_mode = 'auto_queue' AND cardinality(v_accounts) = 0 AND v_group IS NULL THEN
    RAISE EXCEPTION 'Choose at least one account or group for automatic posting';
  END IF;
  UPDATE rss_feeds SET name = v_name, mode = p_mode, group_id = v_group, account_ids = v_accounts
  WHERE id = p_feed_id;
END $$;

CREATE OR REPLACE FUNCTION public.set_rss_feed_paused(p_feed_id uuid, p_paused boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM rss_feeds WHERE id = p_feed_id;
  IF v_ws IS NULL OR p_paused IS NULL OR auth.uid() IS NULL OR NOT public.has_workspace_permission(v_ws, auth.uid(), 'publish') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE rss_feeds SET is_paused = p_paused,
    next_fetch_at = CASE WHEN p_paused THEN next_fetch_at ELSE now() END,
    error_count = CASE WHEN p_paused THEN error_count ELSE 0 END
  WHERE id = p_feed_id;
  RETURN p_paused;
END $$;

CREATE OR REPLACE FUNCTION public.delete_rss_feed(p_feed_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM rss_feeds WHERE id = p_feed_id;
  IF v_ws IS NULL OR auth.uid() IS NULL OR NOT public.has_workspace_permission(v_ws, auth.uid(), 'publish') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  DELETE FROM rss_feeds WHERE id = p_feed_id;
END $$;

-- p_status: 'new' (default), 'used', 'dismissed', 'queued' or 'all'. Newest first.
CREATE OR REPLACE FUNCTION public.list_rss_items(
  p_workspace_id uuid, p_feed_id uuid, p_status text, p_search text, p_limit integer, p_offset integer)
RETURNS TABLE (id uuid, feed_id uuid, feed_name text, title text, link text, summary text, image_url text,
               published_at timestamptz, fetched_at timestamptz, status text, note text, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_status text := coalesce(nullif(p_status, ''), 'new');
  v_like text := CASE WHEN nullif(btrim(p_search), '') IS NULL THEN NULL
                      ELSE '%' || replace(replace(replace(left(btrim(p_search), 100), '\', '\\'), '%', '\%'), '_', '\_') || '%' END;
BEGIN
  IF v_uid IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF v_status NOT IN ('new', 'used', 'dismissed', 'queued', 'all') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  RETURN QUERY
  SELECT i.id, i.feed_id, f.name, i.title, i.link, i.summary, i.image_url, i.published_at, i.fetched_at, i.status, i.note,
         count(*) OVER ()
  FROM rss_feed_items i JOIN rss_feeds f ON f.id = i.feed_id
  WHERE i.workspace_id = p_workspace_id
    AND (p_feed_id IS NULL OR i.feed_id = p_feed_id)
    AND (CASE WHEN v_status = 'all' THEN i.status <> 'skipped' ELSE i.status = v_status END)
    AND (v_like IS NULL OR i.title ILIKE v_like OR i.summary ILIKE v_like)
  ORDER BY i.sort_at DESC, i.id
  LIMIT least(greatest(coalesce(p_limit, 30), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0);
END $$;

-- 'used' after a post was made from the item, 'dismissed', or back to 'new'.
CREATE OR REPLACE FUNCTION public.set_rss_items_status(p_item_ids uuid[], p_status text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_count integer;
BEGIN
  IF v_uid IS NULL OR p_status IS NULL OR p_status NOT IN ('new', 'used', 'dismissed') OR cardinality(coalesce(p_item_ids, '{}')) > 200 THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF EXISTS (SELECT 1 FROM rss_feed_items i WHERE i.id = ANY (p_item_ids)
             AND NOT public.has_workspace_permission(i.workspace_id, v_uid, 'publish')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE rss_feed_items SET status = p_status, note = NULL WHERE id = ANY (p_item_ids) AND status <> 'skipped';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

-- ============================================================
-- CRON
-- ============================================================
CREATE OR REPLACE FUNCTION public.invoke_rss_fetch()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_url text; v_secret text; v_request_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rss_feeds WHERE NOT is_paused AND next_fetch_at <= now()) THEN RETURN NULL; END IF;
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'rss_fetch_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL OR v_url = '' OR v_secret = '' THEN
    RAISE WARNING 'invoke_rss_fetch: Vault secrets rss_fetch_url and cron_secret must be set';
    RETURN NULL;
  END IF;
  SELECT net.http_post(
    url := v_url,
    body := '{"action":"work"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 300000
  ) INTO v_request_id;
  RETURN v_request_id;
END $$;

-- ============================================================
-- GRANTS
-- ============================================================
REVOKE ALL ON FUNCTION public.rss_feed_quota_for(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rss_targets_refusal(uuid, uuid, text, uuid[], uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rss_feed_add_refusal(uuid, uuid, text, text, uuid[], uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rss_insert_items(uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rss_queue_item(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_rss_feed(uuid, uuid, text, text, text, uuid[], uuid, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_rss_feeds(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_rss_fetch(uuid, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rss_feed_failed(uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.invoke_rss_fetch() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rss_feed_add_refusal(uuid, uuid, text, text, uuid[], uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.add_rss_feed(uuid, uuid, text, text, text, uuid[], uuid, text, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_rss_feeds(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_rss_fetch(uuid, jsonb, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rss_feed_failed(uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.invoke_rss_fetch() TO service_role;

REVOKE ALL ON FUNCTION public.rss_feed_quota(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_rss_feeds(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_rss_feed(uuid, text, text, uuid[], uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_rss_feed_paused(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_rss_feed(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_rss_items(uuid, uuid, text, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_rss_items_status(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rss_feed_quota(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_rss_feeds(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_rss_feed(uuid, text, text, uuid[], uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_rss_feed_paused(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_rss_feed(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_rss_items(uuid, uuid, text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_rss_items_status(uuid[], text) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sociovik-rss-fetch') THEN
    PERFORM cron.unschedule('sociovik-rss-fetch');
  END IF;
  PERFORM cron.schedule('sociovik-rss-fetch', '*/30 * * * *', 'SELECT public.invoke_rss_fetch();');
END $$;
