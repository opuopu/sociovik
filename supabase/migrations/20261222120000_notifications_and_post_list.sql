/*
  # Notifications made by the database, and one list of all posts (T-417)

  - Triggers write the news about posts, accounts and renewals, so every path is covered: scheduler, "Publish now",
    the app and the server.
  - They run once per statement. News of the same kind that the person has not read yet is added to the same
    notification for one hour, so 200 posts give one notification and not 200.
  - A notification that cannot be written gives a warning in the log. The change itself always goes on.
  - The scheduler still sends its own message about a failed post. It is dropped when the trigger was first.
  - list_workspace_posts applies the account rights of ADR-007 and pages in the database.

  No table column is added and no existing row is changed. Notification metadata made here:
  event, key (what may be put together) and items (what is counted).
*/
SET LOCAL lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications (user_id, created_at DESC);

-- ============================================================
-- WRITING ONE NOTIFICATION
-- ============================================================
CREATE OR REPLACE FUNCTION public.platform_label(p_platform text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE p_platform WHEN 'twitter' THEN 'X' WHEN 'x' THEN 'X' WHEN 'linkedin' THEN 'LinkedIn' WHEN 'tiktok' THEN 'TikTok'
    WHEN 'youtube' THEN 'YouTube' WHEN 'whatsapp' THEN 'WhatsApp' WHEN 'google_business' THEN 'Google Business'
    ELSE initcap(coalesce(nullif(p_platform, ''), 'social')) END;
$$;

-- "Facebook, Main page". The account is named only when the reader may use it.
CREATE OR REPLACE FUNCTION public.post_place_label(p_reader_id uuid, p_platform text, p_account_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT concat_ws(', ', public.platform_label(p_platform),
    (SELECT coalesce(nullif(a.account_display_name, ''), a.account_username) FROM social_accounts a
     WHERE a.id = p_account_id AND public.can_use_account(p_reader_id, a.id, 'view')));
$$;

-- Adds to an unread notification of the last hour with the same key, or writes a new one. p_title and p_message are for
-- one item, p_titles (with %s for the number) and p_messages for more. Never raises, and skips a row that is locked.
CREATE OR REPLACE FUNCTION public.push_notification(p_user_id uuid, p_workspace_id uuid, p_type text, p_event text, p_key text,
  p_items text[], p_title text, p_message text, p_titles text, p_messages text, p_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $$
DECLARE
  v_key text := concat_ws(':', p_event, coalesce(p_workspace_id::text, 'private'), p_key);
  v_old record;
  v_items text[];
  v_title text;
  v_message text;
  v_metadata jsonb;
BEGIN
  SELECT n.id, n.metadata INTO v_old FROM notifications n
  WHERE n.user_id = p_user_id AND n.created_at > now() - interval '1 hour' AND n.is_read IS NOT TRUE AND n.metadata->>'key' = v_key
  ORDER BY n.created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED;

  v_items := ARRAY(SELECT jsonb_array_elements_text(coalesce(v_old.metadata->'items', '[]'::jsonb)) UNION SELECT unnest(p_items));
  IF cardinality(v_items) = 0 THEN RETURN; END IF;
  v_title := left(CASE WHEN cardinality(v_items) = 1 THEN p_title ELSE replace(p_titles, '%s', cardinality(v_items)::text) END, 200);
  v_message := left(CASE WHEN cardinality(v_items) = 1 THEN p_message ELSE p_messages END, 500);
  v_metadata := jsonb_build_object('event', p_event, 'key', v_key, 'items', to_jsonb(v_items));

  IF v_old.id IS NOT NULL THEN
    UPDATE notifications n SET title = v_title, message = v_message, metadata = v_metadata WHERE n.id = v_old.id;
  ELSE
    INSERT INTO notifications (user_id, workspace_id, type, title, message, action_url, metadata)
    VALUES (p_user_id, p_workspace_id, p_type, v_title, v_message, p_url, v_metadata);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'notification % not written: %', p_event, SQLERRM;
END;
$$;

-- Notifications written by a member (tasks, approval links) cannot pass for the ones of this file.
CREATE OR REPLACE FUNCTION public.clean_member_notification()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF jsonb_typeof(NEW.metadata) = 'object' THEN
    NEW.metadata := NEW.metadata - 'event' - 'key' - 'items';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER clean_member_notification_trg BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (current_user IN ('authenticated', 'anon')) EXECUTE FUNCTION public.clean_member_notification();

-- The scheduler reports a failed post right after the trigger below has done so. If the trigger could not, its message stays.
CREATE OR REPLACE FUNCTION public.skip_known_failure()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM notifications n
             WHERE n.user_id = NEW.user_id AND n.type = 'publish_failed' AND n.created_at > now() - interval '70 minutes'
               AND n.metadata->'items' ? (NEW.metadata->>'post_id')) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER skip_known_failure_trg BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (current_user = 'service_role' AND NEW.type = 'publish_failed' AND NEW.metadata ? 'post_id')
  EXECUTE FUNCTION public.skip_known_failure();

-- ============================================================
-- POSTS
-- ============================================================
CREATE OR REPLACE FUNCTION public.notify_post_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $$
DECLARE
  r record;
  v_post record;
  v_name text;
  v_place text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM new_rows n JOIN old_rows o ON o.id = n.id
                 WHERE (n.status = 'failed' AND o.status IS DISTINCT FROM 'failed') OR n.approval_status <> o.approval_status) THEN
    RETURN NULL;
  END IF;

  -- Failed: the author, also after leaving the workspace, because it is their own post.
  BEGIN
    FOR r IN
      SELECT n.user_id, n.workspace_id, array_agg(n.id::text) AS items, min(n.id::text)::uuid AS one
      FROM new_rows n JOIN old_rows o ON o.id = n.id
      WHERE n.status = 'failed' AND o.status IS DISTINCT FROM 'failed'
      GROUP BY n.user_id, n.workspace_id
    LOOP
      SELECT n.platform, n.social_account_id, coalesce(nullif(n.error_message, ''), 'Publishing failed.') AS reason INTO v_post
      FROM new_rows n WHERE n.id = r.one;
      PERFORM public.push_notification(r.user_id, r.workspace_id, 'publish_failed', 'post_failed', NULL, r.items,
        CASE WHEN strpos(v_post.reason, 'may already be live') > 0 THEN 'Check your ' || public.platform_label(v_post.platform) || ' post'
             ELSE 'Your ' || public.platform_label(v_post.platform) || ' post was not published' END,
        public.post_place_label(r.user_id, v_post.platform, v_post.social_account_id) || ': ' || v_post.reason,
        '%s posts were not published', 'Open Failed posts and read each reason before you try again.', '/dashboard/publish/failed');
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'news about failed posts not written: %', SQLERRM;
  END;

  -- Sent for approval: everybody who can approve it, the same people as can_review_post, except the author.
  -- One question per person and not one per post, so 200 posts stay fast.
  BEGIN
    FOR r IN
      WITH sent AS MATERIALIZED (
        SELECT n.id, n.user_id, n.workspace_id, n.social_account_id FROM new_rows n JOIN old_rows o ON o.id = n.id
        WHERE n.approval_status = 'pending' AND o.approval_status <> 'pending' AND n.workspace_id IS NOT NULL
      ), people AS MATERIALIZED (
        SELECT m.workspace_id, m.user_id, public.workspace_role(m.workspace_id, m.user_id) IN ('owner', 'admin') AS sees_all
        FROM (
          SELECT w.id AS workspace_id, w.owner_id AS user_id FROM workspaces w WHERE w.id IN (SELECT s.workspace_id FROM sent s)
          UNION
          SELECT wm.workspace_id, wm.user_id FROM workspace_members wm
          WHERE wm.workspace_id IN (SELECT s.workspace_id FROM sent s) AND wm.status = 'active'
        ) m
        WHERE public.has_workspace_permission(m.workspace_id, m.user_id, 'approve_posts')
      ), usable AS MATERIALIZED (
        SELECT p.workspace_id, p.user_id, u.account_id
        FROM people p CROSS JOIN LATERAL public.usable_shared_accounts(p.workspace_id, p.user_id, NULL) u
        WHERE NOT p.sees_all
      )
      SELECT p.user_id, s.workspace_id, s.user_id AS author_id, array_agg(s.id::text) AS items, min(s.id::text)::uuid AS one
      FROM sent s JOIN people p ON p.workspace_id = s.workspace_id AND p.user_id <> s.user_id
      WHERE p.sees_all OR EXISTS (SELECT 1 FROM usable u
        WHERE u.workspace_id = s.workspace_id AND u.user_id = p.user_id AND u.account_id = s.social_account_id)
      GROUP BY p.user_id, s.workspace_id, s.user_id
    LOOP
      SELECT n.platform, n.social_account_id, n.content INTO v_post FROM new_rows n WHERE n.id = r.one;
      v_name := coalesce((SELECT nullif(up.full_name, '') FROM users_profile up WHERE up.id = r.author_id), 'A teammate');
      PERFORM public.push_notification(r.user_id, r.workspace_id, 'approval_request', 'post_waiting', r.author_id::text, r.items,
        v_name || ' sent a post for approval',
        concat_ws(': ', public.post_place_label(r.user_id, v_post.platform, v_post.social_account_id), nullif(left(v_post.content, 120), '')),
        replace(v_name, '%s', '') || ' sent %s posts for approval', 'Open Approvals to read them.', '/dashboard/approvals');
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'news about waiting posts not written: %', SQLERRM;
  END;

  -- Approved or rejected by somebody else: the author, while an active member.
  BEGIN
    FOR r IN
      SELECT n.user_id, n.workspace_id, n.approval_status, array_agg(n.id::text) AS items, min(n.id::text)::uuid AS one
      FROM new_rows n JOIN old_rows o ON o.id = n.id
      WHERE o.approval_status = 'pending' AND n.approval_status IN ('approved', 'rejected')
        AND n.reviewed_by IS DISTINCT FROM n.user_id
      GROUP BY n.user_id, n.workspace_id, n.approval_status
    LOOP
      CONTINUE WHEN public.workspace_role(r.workspace_id, r.user_id) IS NULL;
      SELECT n.platform, n.social_account_id, n.approval_note,
        (SELECT nullif(up.full_name, '') FROM users_profile up WHERE up.id = n.reviewed_by) AS reviewer
      INTO v_post FROM new_rows n WHERE n.id = r.one;
      v_place := public.post_place_label(r.user_id, v_post.platform, v_post.social_account_id);
      IF r.approval_status = 'approved' THEN
        PERFORM public.push_notification(r.user_id, r.workspace_id, 'approval_approved', 'post_approved', NULL, r.items,
          'Your post was approved',
          v_place || coalesce('. Approved by ' || v_post.reviewer, '') || '. It goes out at its planned time.',
          '%s of your posts were approved', 'They go out at their planned times.', '/dashboard/publish/scheduled');
      ELSE
        PERFORM public.push_notification(r.user_id, r.workspace_id, 'approval_rejected', 'post_rejected', NULL, r.items,
          'Your post was rejected',
          v_place || coalesce('. Rejected by ' || v_post.reviewer, '') || coalesce(': ' || v_post.approval_note, '.'),
          '%s of your posts were rejected', 'Open Drafts to read the notes and change them.', '/dashboard/drafts');
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'news about reviewed posts not written: %', SQLERRM;
  END;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'news about posts not written: %', SQLERRM;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER notify_post_changes_trg AFTER UPDATE ON public.publishing_posts
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.notify_post_changes();

-- ============================================================
-- ACCOUNTS
-- ============================================================
CREATE OR REPLACE FUNCTION public.account_state(p_is_active boolean, p_status text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p_is_active IS FALSE THEN 'off' WHEN coalesce(p_status, 'connected') = 'connected' THEN 'on' ELSE 'broken' END;
$$;

-- A private account: the person who connected it. A shared one: owner and admins, the person who connected it, and
-- everybody who may use it and may connect accounts. When it is removed its assignments are gone too, so then only the
-- first two. Rows: id, key, user_id, workspace_id, platform, name, state ('on', 'broken' or 'off').
CREATE OR REPLACE FUNCTION public.notify_account_rows(p_rows jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_name text;
BEGIN
  FOR r IN
    WITH changed AS MATERIALIZED (
      SELECT x.* FROM jsonb_to_recordset(p_rows)
        AS x(id uuid, key text, user_id uuid, workspace_id uuid, platform text, name text, state text)
    ), people AS MATERIALIZED (
      SELECT m.workspace_id, m.user_id, public.workspace_role(m.workspace_id, m.user_id) IN ('owner', 'admin') AS sees_all,
        public.has_workspace_permission(m.workspace_id, m.user_id, 'connect_accounts') AS connects
      FROM (
        SELECT w.id AS workspace_id, w.owner_id AS user_id FROM workspaces w WHERE w.id IN (SELECT c.workspace_id FROM changed c)
        UNION
        SELECT wm.workspace_id, wm.user_id FROM workspace_members wm
        WHERE wm.workspace_id IN (SELECT c.workspace_id FROM changed c) AND wm.status = 'active'
      ) m
    ), usable AS MATERIALIZED (
      SELECT p.workspace_id, p.user_id, u.account_id
      FROM people p CROSS JOIN LATERAL public.usable_shared_accounts(p.workspace_id, p.user_id, NULL) u
      WHERE p.connects AND NOT p.sees_all
    ), told AS (
      SELECT c.user_id AS reader_id, c.* FROM changed c WHERE c.workspace_id IS NULL
      UNION ALL
      SELECT p.user_id, c.* FROM changed c JOIN people p ON p.workspace_id = c.workspace_id
      WHERE p.sees_all OR p.user_id = c.user_id OR EXISTS (SELECT 1 FROM usable u
        WHERE u.workspace_id = c.workspace_id AND u.user_id = p.user_id AND u.account_id = c.id)
    )
    SELECT t.reader_id, t.workspace_id, t.state, array_agg(DISTINCT t.key) AS items, min(t.name) AS name, min(t.platform) AS platform
    FROM told t GROUP BY t.reader_id, t.workspace_id, t.state
  LOOP
    v_name := coalesce(nullif(r.name, ''), 'Your account');
    PERFORM public.push_notification(r.reader_id, r.workspace_id, 'general',
      CASE r.state WHEN 'on' THEN 'account_connected' WHEN 'broken' THEN 'account_reconnect' ELSE 'account_disconnected' END, NULL, r.items,
      v_name || CASE r.state WHEN 'on' THEN ' was connected' WHEN 'broken' THEN ' needs to be reconnected' ELSE ' was disconnected' END,
      public.platform_label(r.platform) || CASE r.state WHEN 'on' THEN ' account.'
        WHEN 'broken' THEN ' account. Posts to it will fail until it is connected again.'
        ELSE ' account. Scheduled posts to it will fail.' END,
      CASE r.state WHEN 'on' THEN '%s accounts were connected' WHEN 'broken' THEN '%s accounts need to be reconnected'
        ELSE '%s accounts were disconnected' END,
      CASE r.state WHEN 'on' THEN 'Open Social accounts to see them.'
        WHEN 'broken' THEN 'Posts to them will fail until they are connected again.'
        ELSE 'Scheduled posts to them will fail.' END,
      '/dashboard/accounts');
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_account_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $$
DECLARE v_rows jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT jsonb_agg(jsonb_build_object('id', n.id, 'key', n.platform || ':' || coalesce(nullif(n.external_id, ''), n.id::text),
      'user_id', n.user_id, 'workspace_id', n.workspace_id, 'platform', n.platform,
      'name', coalesce(nullif(n.account_display_name, ''), n.account_username), 'state', 'on')) INTO v_rows
    FROM new_rows n WHERE public.account_state(n.is_active, n.connection_status) = 'on';
  ELSIF TG_OP = 'UPDATE' THEN
    SELECT jsonb_agg(jsonb_build_object('id', n.id, 'key', n.platform || ':' || coalesce(nullif(n.external_id, ''), n.id::text),
      'user_id', n.user_id, 'workspace_id', n.workspace_id, 'platform', n.platform,
      'name', coalesce(nullif(n.account_display_name, ''), n.account_username),
      'state', public.account_state(n.is_active, n.connection_status))) INTO v_rows
    FROM new_rows n JOIN old_rows o ON o.id = n.id
    WHERE (n.is_active, n.connection_status) IS DISTINCT FROM (o.is_active, o.connection_status)
      AND public.account_state(n.is_active, n.connection_status) <> public.account_state(o.is_active, o.connection_status)
      -- A disconnected account with another error is still disconnected.
      AND NOT (public.account_state(n.is_active, n.connection_status) = 'broken' AND public.account_state(o.is_active, o.connection_status) = 'off');
  ELSE
    SELECT jsonb_agg(jsonb_build_object('id', o.id, 'key', o.platform || ':' || coalesce(nullif(o.external_id, ''), o.id::text),
      'user_id', o.user_id, 'workspace_id', o.workspace_id, 'platform', o.platform,
      'name', coalesce(nullif(o.account_display_name, ''), o.account_username), 'state', 'off')) INTO v_rows
    FROM old_rows o
    WHERE public.account_state(o.is_active, o.connection_status) <> 'off'
      -- A second row of the same account was cleaned up: the account itself is still there.
      AND NOT EXISTS (SELECT 1 FROM social_accounts a
        WHERE o.external_id <> '' AND a.platform = o.platform AND a.external_id = o.external_id
          AND a.workspace_id IS NOT DISTINCT FROM o.workspace_id AND (o.workspace_id IS NOT NULL OR a.user_id = o.user_id));
  END IF;
  IF v_rows IS NOT NULL THEN
    PERFORM public.notify_account_rows(v_rows);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'news about accounts not written: %', SQLERRM;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER notify_account_insert_trg AFTER INSERT ON public.social_accounts
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.notify_account_changes();
CREATE OR REPLACE TRIGGER notify_account_update_trg AFTER UPDATE ON public.social_accounts
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.notify_account_changes();
CREATE OR REPLACE TRIGGER notify_account_delete_trg AFTER DELETE ON public.social_accounts
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.notify_account_changes();

-- ============================================================
-- PLAN RENEWED: only the person who pays
-- ============================================================
CREATE OR REPLACE FUNCTION public.notify_plan_renewed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $$
DECLARE
  v_message text := 'Your ' || initcap(NEW.plan) || ' plan now runs until '
    || to_char(NEW.current_period_end AT TIME ZONE 'UTC', 'FMDD Mon YYYY') || '.';
BEGIN
  PERFORM public.push_notification(NEW.user_id, NULL, 'subscription_alert', 'plan_renewed', NULL,
    ARRAY[to_char(NEW.current_period_end AT TIME ZONE 'UTC', 'YYYY-MM-DD')],
    'Your plan was renewed', v_message, 'Your plan was renewed', v_message, '/billing');
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'news about a renewal not written: %', SQLERRM;
  RETURN NULL;
END;
$$;
-- The first payment turns a 'pending' row active: that is a purchase and not a renewal.
CREATE OR REPLACE TRIGGER notify_plan_renewed_trg AFTER UPDATE ON public.subscriptions
  FOR EACH ROW WHEN (OLD.status <> 'pending' AND NEW.status = 'active' AND NEW.plan <> 'free'
    AND NEW.razorpay_payment_id IS DISTINCT FROM OLD.razorpay_payment_id
    AND NEW.current_period_end > coalesce(OLD.current_period_end, '-infinity'::timestamptz))
  EXECUTE FUNCTION public.notify_plan_renewed();

-- ============================================================
-- ALL POSTS
-- ============================================================
-- Who sees what: everybody their own posts of this workspace (and the ones without a workspace). Posts of teammates only
-- on accounts the caller can use. A teammate's draft is shown only to approvers and only while it waits for approval, as in
-- list_posts_to_review: a rejected post may hold new text that its author has not sent yet.
-- A cancelled post is shown to its author only, because it may be a draft that was never sent.
-- Returns {"counts": {"all": n, "draft": n, ...}, "posts": [...]}. The counts use every filter except p_state.
CREATE OR REPLACE FUNCTION public.list_workspace_posts(
  p_workspace_id uuid, p_state text, p_account_ids uuid[], p_group_ids uuid[], p_platforms text[], p_author_id uuid,
  p_from timestamptz, p_to timestamptz, p_search text, p_limit int, p_offset int)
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
        'permalink', nullif(p.external_permalink, ''), 'error_message', nullif(p.error_message, '')) ORDER BY g.n)
      FROM page g
      JOIN publishing_posts p ON p.id = g.id
      LEFT JOIN users_profile up ON up.id = p.user_id
      LEFT JOIN social_accounts a ON a.id = g.seen_account), '[]'::jsonb))
  INTO v_result;
  RETURN v_result;
END;
$$;

-- ============================================================
-- WHO MAY CALL WHAT
-- ============================================================
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['platform_label(text)', 'post_place_label(uuid, text, uuid)', 'account_state(boolean, text)',
    'push_notification(uuid, uuid, text, text, text, text[], text, text, text, text, text)', 'notify_account_rows(jsonb)',
    'clean_member_notification()', 'skip_known_failure()', 'notify_post_changes()', 'notify_account_changes()', 'notify_plan_renewed()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  REVOKE ALL ON FUNCTION public.list_workspace_posts(uuid, text, uuid[], uuid[], text[], uuid, timestamptz, timestamptz, text, int, int) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.list_workspace_posts(uuid, text, uuid[], uuid[], text[], uuid, timestamptz, timestamptz, text, int, int) TO authenticated, service_role;
END $$;
