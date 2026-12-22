SET LOCAL lock_timeout = '5s';
/*
  Bulk import, checked by the server (ADR-034). Additive: one new column, two new functions.

  bulk_import_posts(p_workspace_id, p_rows, p_mode) is the only way the bulk import page saves.
  It does not trust the browser: every row is checked again here.
    - mode 'schedule': a row is {key, text, media_urls[], scheduled_at, first_comment, tags[], account_ids[], status}.
      One post per account. The caller must be allowed to post to each account (ADR-007).
      status is 'scheduled' (default) or 'draft'. An author who needs approval never gets a scheduled
      post: it is saved as a draft and sent for approval.
    - mode 'library': a row is {key, text, media_urls[], tags[], folder_id}. The text becomes a saved
      caption, each media link a media item.
  A row is saved whole (posts and tag links) or not at all; a refused row comes back with its reason
  and the other rows are still saved. The key of a row makes a second call safe: what is already
  saved is not saved again, and its missing tag links are added.
  Not applied by this task.
*/

-- Saved captions had no place for the key of an imported row.
ALTER TABLE public.ai_content_library ADD COLUMN IF NOT EXISTS import_key text;

-- True for an address that looks public: http or https, no sign-in part, a normal host name,
-- not this machine and not a private network. The address is never fetched here.
CREATE OR REPLACE FUNCTION public.bulk_import_url_ok(p_url text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE m text[]; h text; o text[];
BEGIN
  IF p_url IS NULL OR length(p_url) > 2048 OR p_url ~ '[[:space:][:cntrl:]<>"\\]' THEN RETURN false; END IF;
  m := regexp_match(p_url, '^https?://([^/?#]*)', 'i');
  IF m IS NULL THEN RETURN false; END IF;
  h := lower(m[1]);
  IF strpos(h, '@') > 0 OR strpos(h, '[') > 0 OR strpos(h, ']') > 0 THEN RETURN false; END IF;  -- sign-in part, or an IPv6 literal
  h := regexp_replace(h, ':[0-9]{0,5}$', '');             -- port
  h := regexp_replace(h, '\.$', '');
  IF h !~ '^[a-z0-9]([a-z0-9_-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9_-]*[a-z0-9])?)+$' THEN RETURN false; END IF;
  IF h ~ '(^|\.)(localhost|local|internal|lan|home|intranet)$' THEN RETURN false; END IF;
  -- A host that ends in a number is an IP address: four parts, each 0 to 255, and public.
  IF h ~ '\.(0x[0-9a-f]*|[0-9]+)$' THEN
    o := regexp_match(h, '^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$');
    IF o IS NULL OR o[1]::int > 255 OR o[2]::int > 255 OR o[3]::int > 255 OR o[4]::int > 255 THEN RETURN false; END IF;
    IF o[1] ~ '^0[0-9]' OR o[2] ~ '^0[0-9]' OR o[3] ~ '^0[0-9]' OR o[4] ~ '^0[0-9]' THEN RETURN false; END IF;  -- octal forms
    IF o[1]::int IN (0, 10, 127) OR o[1]::int >= 224 THEN RETURN false; END IF;
    IF o[1]::int = 169 AND o[2]::int = 254 THEN RETURN false; END IF;
    IF o[1]::int = 172 AND o[2]::int BETWEEN 16 AND 31 THEN RETURN false; END IF;
    IF o[1]::int = 192 AND o[2]::int = 168 THEN RETURN false; END IF;
    IF o[1]::int = 100 AND o[2]::int BETWEEN 64 AND 127 THEN RETURN false; END IF;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.bulk_import_url_ok(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_import_url_ok(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bulk_import_posts(p_workspace_id uuid, p_rows jsonb, p_mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sched boolean;
  v_owner uuid; v_admin boolean; v_state jsonb; v_plan_limit integer; v_limit integer; v_ok boolean; v_count integer;
  v_needs boolean := false; v_can_tag boolean := true;
  v_have jsonb := '{}'::jsonb;        -- import key -> the post an earlier call saved
  v_acc jsonb := '{}'::jsonb;         -- account id -> platform and why it is refused
  v_seen text[] := '{}';
  v_pending uuid[] := '{}';           -- sent for approval in one statement at the end
  v_out jsonb := '[]'::jsonb;
  v_row jsonb; v_key text; v_err text; v_items jsonb; v_row_pending uuid[];
  v_text text; v_media text[]; v_tags text[]; v_tag_ids uuid[]; v_comment text; v_status text; v_at timestamptz;
  v_accounts text[]; v_folder uuid; v_videos integer;
  v_name text; v_tag uuid; v_url text; v_a text; v_info jsonb; v_ikey text; v_old jsonb; v_id uuid; v_result text;
  v_changed boolean; v_new_status text; v_new_approval text;
BEGIN
  -- ── The whole call ─────────────────────────────────────────────────
  IF v_uid IS NULL OR p_workspace_id IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('schedule', 'library') THEN RAISE EXCEPTION 'Unknown mode'; END IF;
  v_sched := p_mode = 'schedule';
  IF v_sched AND NOT public.has_workspace_permission(p_workspace_id, v_uid, 'publish') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT v_sched AND NOT public.library_can(p_workspace_id, v_uid, true) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  -- Two-factor rule of the workspace (ADR-029), when that migration is in place.
  IF to_regprocedure('public.workspace_mfa_ok(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT public.workspace_mfa_ok($1)' INTO v_ok USING p_workspace_id;
    IF NOT coalesce(v_ok, false) THEN
      RAISE EXCEPTION 'Two-factor sign in is required in this workspace' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN RAISE EXCEPTION 'Rows are not valid'; END IF;

  -- Row limit: 500, or the batch size of the plan of the person who pays (the workspace owner) when lower.
  SELECT w.owner_id INTO v_owner FROM workspaces w WHERE w.id = p_workspace_id;
  SELECT coalesce(u.is_admin, false) INTO v_admin FROM users_profile u WHERE u.id = v_owner;
  IF coalesce(v_admin, false) THEN
    v_limit := 500;
  ELSE
    v_state := public.own_plan_state(v_owner);
    IF v_state->>'state' = 'locked' OR v_state->>'plan' IS NULL THEN
      RAISE EXCEPTION 'Choose a plan to import in bulk' USING HINT = 'plan_required';
    END IF;
    SELECT l.bulk_schedule_batch INTO v_plan_limit FROM plan_limits l WHERE l.plan_key = v_state->>'plan';
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose a plan to import in bulk' USING HINT = 'plan_required'; END IF;
    v_limit := least(500, coalesce(v_plan_limit, 500));   -- NULL in the plan = no limit of its own
  END IF;
  IF jsonb_array_length(p_rows) > v_limit THEN
    RAISE EXCEPTION 'You can import % rows at a time', v_limit USING HINT = 'bulk_limit';
  END IF;
  IF jsonb_array_length(p_rows) = 0 THEN RETURN v_out; END IF;

  -- One import at a time per person and workspace, so two calls cannot both save the same row.
  PERFORM pg_advisory_xact_lock(hashtextextended('bulk_import:' || p_workspace_id::text || ':' || v_uid::text, 0));

  IF v_sched THEN
    SELECT coalesce(sum(jsonb_array_length(r->'account_ids')), 0) INTO v_count
    FROM jsonb_array_elements(p_rows) r WHERE jsonb_typeof(r) = 'object' AND jsonb_typeof(r->'account_ids') = 'array';
    IF v_count > 2000 THEN RAISE EXCEPTION 'This would make % posts. The limit is 2000', v_count USING HINT = 'bulk_limit'; END IF;
    v_needs := public.needs_post_approval(p_workspace_id, v_uid);
    v_can_tag := coalesce(public.workspace_role(p_workspace_id, v_uid) IN ('owner', 'admin', 'manager'), false);
    SELECT coalesce(jsonb_object_agg(p.metadata->>'import_key', jsonb_build_object(
             'id', p.id, 'status', p.status, 'approval', p.approval_status, 'account', p.social_account_id)), '{}'::jsonb)
    INTO v_have
    FROM publishing_posts p
    WHERE p.user_id = v_uid AND p.workspace_id = p_workspace_id
      AND p.metadata->>'import_key' IN (
        SELECT (r->>'key') || '-' || a
        FROM jsonb_array_elements(p_rows) r
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(r) = 'object' AND jsonb_typeof(r->'account_ids') = 'array' THEN r->'account_ids' ELSE '[]'::jsonb END) a
        WHERE jsonb_typeof(r) = 'object' AND jsonb_typeof(r->'key') = 'string');
  END IF;

  -- ── Row by row. A row that raises is undone alone. ──────────────────
  FOR v_row IN SELECT t.value FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(value, o) ORDER BY t.o LOOP
    v_key := CASE WHEN jsonb_typeof(v_row) = 'object' AND jsonb_typeof(v_row->'key') = 'string' THEN v_row->>'key' END;
    v_err := NULL;
    v_items := '[]'::jsonb;
    v_row_pending := '{}';
    BEGIN
      IF v_key IS NULL OR v_key !~ '^[A-Za-z0-9_-]{8,80}$' THEN RAISE EXCEPTION 'This row has no key'; END IF;
      IF v_key = ANY (v_seen) THEN RAISE EXCEPTION 'Same row twice'; END IF;
      v_seen := v_seen || v_key;

      -- Text and media
      IF jsonb_typeof(v_row->'text') NOT IN ('string', 'null') THEN RAISE EXCEPTION 'The text is not valid'; END IF;
      v_text := btrim(coalesce(v_row->>'text', ''));
      IF length(v_text) > (CASE WHEN v_sched THEN 63206 ELSE 5000 END) THEN RAISE EXCEPTION 'The text is too long'; END IF;
      IF jsonb_typeof(v_row->'media_urls') NOT IN ('array', 'null') THEN RAISE EXCEPTION 'Media links are not valid'; END IF;
      IF jsonb_typeof(v_row->'media_urls') = 'array' AND jsonb_array_length(v_row->'media_urls') > 10 THEN
        RAISE EXCEPTION 'A post can have 10 media files at most';
      END IF;
      v_media := ARRAY(SELECT e #>> '{}' FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_row->'media_urls') = 'array' THEN v_row->'media_urls' ELSE '[]'::jsonb END) WITH ORDINALITY AS t(e, o) ORDER BY o);
      IF v_text = '' AND cardinality(v_media) = 0 THEN RAISE EXCEPTION 'The row has no text and no media'; END IF;
      v_videos := 0;
      FOREACH v_url IN ARRAY v_media LOOP
        IF NOT coalesce(public.bulk_import_url_ok(v_url), false) THEN RAISE EXCEPTION 'Media link is not a public web address'; END IF;
        IF split_part(split_part(v_url, '#', 1), '?', 1) ~* '\.(mp4|mov|m4v|webm)$' THEN v_videos := v_videos + 1; END IF;
      END LOOP;
      IF (SELECT count(DISTINCT u) FROM unnest(v_media) u) <> cardinality(v_media) THEN
        RAISE EXCEPTION 'The same media link is listed twice';
      END IF;
      IF v_videos > 1 OR (v_videos = 1 AND cardinality(v_media) > 1) THEN RAISE EXCEPTION 'Use one video, or several images'; END IF;

      -- Tags: trimmed, without #, each name once. A missing tag is made only by somebody who may.
      IF jsonb_typeof(v_row->'tags') NOT IN ('array', 'null') THEN RAISE EXCEPTION 'Tags are not valid'; END IF;
      IF jsonb_typeof(v_row->'tags') = 'array' AND jsonb_array_length(v_row->'tags') > 50 THEN RAISE EXCEPTION 'A post can have 10 tags at most'; END IF;
      SELECT coalesce(array_agg(d.n ORDER BY d.o), '{}') INTO v_tags FROM (
        SELECT DISTINCT ON (lower(q.n)) q.n, q.o FROM (
          SELECT btrim(regexp_replace(btrim(coalesce(e #>> '{}', '')), '^#+', '')) AS n, o
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_row->'tags') = 'array' THEN v_row->'tags' ELSE '[]'::jsonb END) WITH ORDINALITY AS t(e, o)) q
        WHERE q.n <> '' ORDER BY lower(q.n), q.o) d;
      IF cardinality(v_tags) > 10 THEN RAISE EXCEPTION 'A post can have 10 tags at most'; END IF;
      v_tag_ids := '{}';
      FOREACH v_name IN ARRAY v_tags LOOP
        IF length(v_name) > 40 THEN RAISE EXCEPTION 'A tag can have 40 characters at most'; END IF;
        v_tag := NULL;
        SELECT t.id INTO v_tag FROM post_tags t WHERE t.workspace_id = p_workspace_id AND lower(t.name) = lower(v_name);
        IF v_tag IS NULL THEN
          IF NOT v_can_tag THEN RAISE EXCEPTION 'The tag "%" does not exist, and your role cannot create tags', v_name; END IF;
          INSERT INTO post_tags (workspace_id, name, created_by) VALUES (p_workspace_id, v_name, v_uid) RETURNING id INTO v_tag;
        END IF;
        v_tag_ids := v_tag_ids || v_tag;
      END LOOP;

      IF v_sched THEN
        -- Status, time, first comment
        IF jsonb_typeof(v_row->'status') NOT IN ('string', 'null') THEN RAISE EXCEPTION 'Status is not valid'; END IF;
        v_status := coalesce(v_row->>'status', 'scheduled');
        IF v_status NOT IN ('scheduled', 'draft') THEN RAISE EXCEPTION 'Status is not valid'; END IF;
        IF jsonb_typeof(v_row->'first_comment') NOT IN ('string', 'null') THEN RAISE EXCEPTION 'The first comment is not valid'; END IF;
        v_comment := nullif(btrim(coalesce(v_row->>'first_comment', '')), '');
        IF length(v_comment) > 2200 THEN RAISE EXCEPTION 'The first comment is too long'; END IF;
        v_at := NULL;
        IF jsonb_typeof(v_row->'scheduled_at') = 'string' THEN
          IF v_row->>'scheduled_at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
            RAISE EXCEPTION 'Date or time is not valid';
          END IF;
          BEGIN
            v_at := (v_row->>'scheduled_at')::timestamptz;
          EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION 'Date or time is not valid';
          END;
        ELSIF jsonb_typeof(v_row->'scheduled_at') IS NOT NULL AND jsonb_typeof(v_row->'scheduled_at') <> 'null' THEN
          RAISE EXCEPTION 'Date or time is not valid';
        END IF;
        IF v_at IS NULL AND v_status = 'scheduled' THEN RAISE EXCEPTION 'Date and time are missing'; END IF;
        IF v_at IS NOT NULL AND v_at <= clock_timestamp() THEN RAISE EXCEPTION 'The time is in the past'; END IF;
        IF v_at > now() + interval '3 years' THEN RAISE EXCEPTION 'Date or time is not valid'; END IF;

        -- Accounts: each one must be usable for posting by the caller, in this workspace (ADR-007).
        -- One answer for every refusal, so nothing is learned about accounts of other people.
        IF jsonb_typeof(v_row->'account_ids') IS DISTINCT FROM 'array' OR jsonb_array_length(v_row->'account_ids') = 0 THEN
          RAISE EXCEPTION 'Choose at least one account';
        END IF;
        IF jsonb_array_length(v_row->'account_ids') > 100 THEN RAISE EXCEPTION 'Too many accounts in one row'; END IF;
        v_accounts := ARRAY(SELECT DISTINCT lower(e #>> '{}') FROM jsonb_array_elements(v_row->'account_ids') AS t(e) ORDER BY 1);
        IF cardinality(v_accounts) <> jsonb_array_length(v_row->'account_ids') THEN RAISE EXCEPTION 'The same account is listed twice'; END IF;
        FOREACH v_a IN ARRAY v_accounts LOOP
          IF v_a IS NULL OR v_a !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            RAISE EXCEPTION 'You cannot post to this account';
          END IF;
          v_info := v_acc->v_a;
          IF v_info IS NULL THEN
            v_info := NULL;
            SELECT jsonb_build_object('platform', a.platform,
                     'bad', a.platform = 'whatsapp' OR a.is_active IS FALSE,
                     'off', a.connection_status IS NOT NULL AND a.connection_status <> 'connected')
            INTO v_info FROM social_accounts a WHERE a.id = v_a::uuid;
            v_info := coalesce(v_info, '{}'::jsonb)
              || jsonb_build_object('refusal', public.post_target_refusal(v_uid, p_workspace_id, v_a::uuid));
            v_acc := v_acc || jsonb_build_object(v_a, v_info);
          END IF;
          IF v_info->>'platform' IS NULL OR v_info->>'refusal' IS NOT NULL OR coalesce((v_info->>'bad')::boolean, true) THEN
            RAISE EXCEPTION 'You cannot post to this account';
          END IF;
          IF coalesce((v_info->>'off')::boolean, false) THEN RAISE EXCEPTION 'Reconnect this account first'; END IF;
        END LOOP;

        -- Save: one post per account.
        FOREACH v_a IN ARRAY v_accounts LOOP
          v_ikey := v_key || '-' || v_a;
          v_old := v_have->v_ikey;
          v_changed := false;
          IF v_old IS NOT NULL THEN
            v_id := (v_old->>'id')::uuid;
            v_result := 'existing';
            v_new_status := v_old->>'status';
            v_new_approval := v_old->>'approval';
            -- A draft left by an earlier try is finished now. Anything else is left as it is.
            IF v_status = 'scheduled' AND v_old->>'status' = 'draft' AND v_old->>'approval' = 'none' AND v_old->>'account' = v_a THEN
              IF v_needs THEN
                v_row_pending := v_row_pending || v_id;
                v_new_approval := 'pending';
              ELSE
                UPDATE publishing_posts SET status = 'scheduled', scheduled_at = v_at
                WHERE id = v_id AND user_id = v_uid AND status = 'draft' AND approval_status = 'none';
                v_new_status := 'scheduled';
              END IF;
              v_changed := true;
            END IF;
          ELSE
            v_result := 'created';
            v_new_status := CASE WHEN v_status = 'scheduled' AND NOT v_needs THEN 'scheduled' ELSE 'draft' END;
            v_new_approval := 'none';
            INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, content, title, status, scheduled_at,
                                          media_urls, link_url, first_comment, metadata)
            VALUES (v_uid, p_workspace_id, v_a::uuid, v_acc->v_a->>'platform', v_text, coalesce(nullif(left(v_text, 80), ''), 'Imported post'),
                    v_new_status, v_at, v_media, '', v_comment, jsonb_build_object('import_key', v_ikey, 'bulk_import', true))
            RETURNING id INTO v_id;
            IF v_status = 'scheduled' AND v_needs THEN
              v_row_pending := v_row_pending || v_id;
              v_new_approval := 'pending';
            END IF;
          END IF;
          -- Tag links, also for a post of an earlier call that has none yet. Ten per post at most.
          FOREACH v_tag IN ARRAY v_tag_ids LOOP
            IF NOT EXISTS (SELECT 1 FROM post_tag_links l WHERE l.post_id = v_id AND l.tag_id = v_tag)
               AND (SELECT count(*) FROM post_tag_links l WHERE l.post_id = v_id) < 10 THEN
              INSERT INTO post_tag_links (post_id, tag_id, workspace_id) VALUES (v_id, v_tag, p_workspace_id);
            END IF;
          END LOOP;
          v_items := v_items || jsonb_build_object('account_id', v_a, 'id', v_id, 'result', v_result,
            'status', v_new_status, 'approval_status', v_new_approval, 'changed', v_changed);
        END LOOP;

      ELSE
        -- Library: the folder must be one of this workspace.
        v_folder := NULL;
        IF jsonb_typeof(v_row->'folder_id') = 'string' THEN
          IF lower(v_row->>'folder_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            RAISE EXCEPTION 'Folder not found in this workspace';
          END IF;
          SELECT f.id INTO v_folder FROM library_folders f WHERE f.id = (v_row->>'folder_id')::uuid AND f.workspace_id = p_workspace_id;
          IF v_folder IS NULL THEN RAISE EXCEPTION 'Folder not found in this workspace'; END IF;
        ELSIF jsonb_typeof(v_row->'folder_id') IS NOT NULL AND jsonb_typeof(v_row->'folder_id') <> 'null' THEN
          RAISE EXCEPTION 'Folder not found in this workspace';
        END IF;

        IF v_text <> '' THEN
          v_id := NULL;
          SELECT c.id INTO v_id FROM ai_content_library c
          WHERE c.workspace_id = p_workspace_id AND c.user_id = v_uid AND c.import_key = v_key ORDER BY c.created_at LIMIT 1;
          v_result := 'existing';
          IF v_id IS NULL THEN
            v_result := 'created';
            INSERT INTO ai_content_library (user_id, workspace_id, title, content, platform, content_type, folder_id, import_key)
            VALUES (v_uid, p_workspace_id, left(regexp_replace(v_text, '\s+', ' ', 'g'), 80), v_text, 'general', 'post', v_folder, v_key)
            RETURNING id INTO v_id;
          END IF;
          FOREACH v_tag IN ARRAY v_tag_ids LOOP
            IF (SELECT count(*) FROM library_item_tags l WHERE l.item_id = v_id AND l.item_source = 'caption') < 10 THEN
              INSERT INTO library_item_tags (item_id, item_source, tag_id, workspace_id) VALUES (v_id, 'caption', v_tag, p_workspace_id)
              ON CONFLICT DO NOTHING;
            END IF;
          END LOOP;
          v_items := v_items || jsonb_build_object('kind', 'caption', 'id', v_id, 'result', v_result);
        END IF;

        FOREACH v_url IN ARRAY v_media LOOP
          v_ikey := 'bulk-media-' || md5(v_url);
          v_id := NULL;
          SELECT m.id INTO v_id FROM media_library m
          WHERE m.workspace_id = p_workspace_id AND m.uploaded_by = v_uid AND m.metadata->>'import_key' = v_ikey AND m.file_url = v_url
          ORDER BY m.created_at LIMIT 1;
          v_result := 'existing';
          IF v_id IS NULL THEN
            v_result := 'created';
            INSERT INTO media_library (workspace_id, name, file_url, file_type, folder_id, uploaded_by, metadata)
            VALUES (p_workspace_id,
                    left(coalesce(nullif(regexp_replace(split_part(split_part(v_url, '#', 1), '?', 1), '^https?://[^/]*/?(.*/)?', '', 'i'), ''),
                                  substring(v_url FROM '^https?://([^/?#]*)')), 120),
                    v_url,
                    CASE WHEN split_part(split_part(v_url, '#', 1), '?', 1) ~* '\.(mp4|mov|m4v|webm)$' THEN 'video' ELSE 'image' END,
                    v_folder, v_uid, jsonb_build_object('source', 'bulk_import', 'external', true, 'import_key', v_ikey))
            RETURNING id INTO v_id;
          END IF;
          FOREACH v_tag IN ARRAY v_tag_ids LOOP
            IF (SELECT count(*) FROM library_item_tags l WHERE l.item_id = v_id AND l.item_source = 'media') < 10 THEN
              INSERT INTO library_item_tags (item_id, item_source, tag_id, workspace_id) VALUES (v_id, 'media', v_tag, p_workspace_id)
              ON CONFLICT DO NOTHING;
            END IF;
          END LOOP;
          v_items := v_items || jsonb_build_object('kind', 'media', 'id', v_id, 'result', v_result);
        END LOOP;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Our own refusals are shown. Anything else is kept out of the answer.
      IF SQLSTATE IN ('P0001', '42501') THEN
        v_err := SQLERRM;
      ELSE
        RAISE WARNING 'bulk import: row not saved: % %', SQLSTATE, SQLERRM;
        v_err := 'This row could not be saved';
      END IF;
      v_items := '[]'::jsonb;
      v_row_pending := '{}';
    END;
    v_pending := v_pending || v_row_pending;
    v_out := v_out || jsonb_build_object('key', v_key, 'error', v_err, 'items', v_items);
  END LOOP;

  -- Sent for approval the way submit_posts_for_approval does it: one statement, so approvers get one notice.
  IF cardinality(v_pending) > 0 THEN
    UPDATE publishing_posts p
    SET status = 'draft', approval_status = 'pending', approval_requested_at = clock_timestamp(),
        approval_note = NULL, reviewed_by = NULL, reviewed_at = NULL
    WHERE p.id = ANY (v_pending) AND p.user_id = v_uid AND p.status = 'draft' AND p.approval_status = 'none';
  END IF;
  RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.bulk_import_posts(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_import_posts(uuid, jsonb, text) TO authenticated;
