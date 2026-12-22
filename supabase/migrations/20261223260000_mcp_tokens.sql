SET LOCAL lock_timeout = '5s';
/*
  Access keys for the SocioVik MCP server (ADR-032, task T-458). Additive.
  - mcp_tokens: one row per key. Only the SHA-256 of the key is stored, plus its last 4 characters
    so people can tell keys apart. The key itself is shown once, by create_mcp_token.
  - A key belongs to one person and one workspace. It works only while that person is an active
    member, and it never gives more than the person has: every tool runs as that person through the
    functions the app uses (ADR-007).
  - Access levels: read (always), write_drafts, schedule. Nothing can publish at once.
  - No direct table rights. The app uses create/list/revoke; the edge function `mcp` uses mcp_call,
    which only the server may run.
*/
CREATE TABLE IF NOT EXISTS public.mcp_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  token_hash   text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  token_hint   text NOT NULL CHECK (token_hint ~ '^[0-9a-f]{4}$'),
  scopes       text[] NOT NULL CHECK (scopes <@ ARRAY['read', 'write_drafts', 'schedule'] AND 'read' = ANY (scopes)),
  expires_at   timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mcp_tokens_hash_key ON public.mcp_tokens (token_hash);
CREATE INDEX IF NOT EXISTS mcp_tokens_owner_idx ON public.mcp_tokens (user_id, workspace_id, created_at DESC);

ALTER TABLE public.mcp_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_tokens FROM PUBLIC, anon, authenticated;

-- ── For the app ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.create_mcp_token(p_workspace_id uuid, p_name text, p_scopes text[], p_days int)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_scopes text[] := ARRAY(SELECT DISTINCT s FROM unnest(array_append(coalesce(p_scopes, '{}'), 'read')) s ORDER BY s);
  v_token text;
  v_id uuid;
  v_expires timestamptz;
BEGIN
  IF v_uid IS NULL OR p_workspace_id IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Give the key a name of up to 60 characters';
  END IF;
  IF NOT v_scopes <@ ARRAY['read', 'write_drafts', 'schedule'] THEN
    RAISE EXCEPTION 'Unknown access level';
  END IF;
  IF v_scopes && ARRAY['write_drafts', 'schedule'] AND NOT public.has_workspace_permission(p_workspace_id, v_uid, 'publish') THEN
    RAISE EXCEPTION 'You cannot write posts in this workspace';
  END IF;
  IF p_days IS NULL OR p_days NOT IN (7, 30, 90, 365) THEN
    RAISE EXCEPTION 'Choose how long the key works';
  END IF;
  -- One at a time per person, so the count below holds.
  PERFORM pg_advisory_xact_lock(hashtextextended('mcp_tokens:' || v_uid::text, 0));
  IF (SELECT count(*) FROM mcp_tokens t WHERE t.user_id = v_uid AND t.revoked_at IS NULL AND t.expires_at > now()) >= 20 THEN
    RAISE EXCEPTION 'You have 20 working keys. Revoke one first.';
  END IF;

  v_token := 'svk_' || encode(extensions.gen_random_bytes(32), 'hex');
  v_expires := now() + make_interval(days => p_days);
  INSERT INTO mcp_tokens (user_id, workspace_id, name, token_hash, token_hint, scopes, expires_at)
  VALUES (v_uid, p_workspace_id, v_name, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), right(v_token, 4), v_scopes, v_expires)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
END $$;

CREATE OR REPLACE FUNCTION public.list_mcp_tokens(p_workspace_id uuid)
RETURNS TABLE (id uuid, name text, scopes text[], token_hint text, created_at timestamptz, expires_at timestamptz,
               last_used_at timestamptz, revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.name, t.scopes, t.token_hint, t.created_at, t.expires_at, t.last_used_at, t.revoked_at
  FROM mcp_tokens t
  WHERE t.user_id = auth.uid() AND t.workspace_id = p_workspace_id
  ORDER BY (t.revoked_at IS NULL AND t.expires_at > now()) DESC, t.created_at DESC, t.id
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.revoke_mcp_token(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE mcp_tokens t SET revoked_at = now()
  WHERE t.id = p_id AND t.user_id = auth.uid() AND t.revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
END $$;

-- ── For the server ───────────────────────────────────────────

-- Reads a time from the tool arguments. NULL when left out; an exception when it is not a time.
CREATE OR REPLACE FUNCTION public.mcp_arg_time(p_args jsonb, p_key text)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
BEGIN
  RETURN nullif(p_args->>p_key, '')::timestamptz;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Give % as a date and time, like 2027-01-31T09:00:00Z', p_key;
END $$;

/*
  Runs one tool for the holder of a key. Answers {"result": ...} or {"error": text, "code": text}.
  Codes: auth (no working key), rate (too many calls), scope (key lacks the access level),
  denied (the person may not do this), input, failed.
  The tool runs as the key's owner: auth.uid() is that person for the rest of this call, so the
  functions of the app apply their rights. The tool's own changes are undone when it fails; the
  call count and last use are kept.
*/
CREATE OR REPLACE FUNCTION public.mcp_call(p_token_hash text, p_tool text, p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  t mcp_tokens;
  v_uid uuid;
  v_ws uuid;
  v_args jsonb := CASE WHEN jsonb_typeof(p_args) = 'object' THEN p_args ELSE '{}'::jsonb END;
  v_need text;
  v_result jsonb;
  v_limit int;
  v_offset int;
  v_account uuid;
  v_platform text;
  v_content text;
  v_at timestamptz;
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
  v_max int;
  v_rate jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('error', 'No working key', 'code', 'auth');
  END IF;
  SELECT * INTO t FROM mcp_tokens k WHERE k.token_hash = p_token_hash AND k.revoked_at IS NULL AND k.expires_at > now();
  IF NOT FOUND OR public.workspace_role(t.workspace_id, t.user_id) IS NULL THEN
    RETURN jsonb_build_object('error', 'No working key', 'code', 'auth');
  END IF;
  v_uid := t.user_id;
  v_ws := t.workspace_id;

  v_rate := public.check_rate_limit('mcp:' || t.id::text, 'mcp', 120, 60);
  IF coalesce((v_rate->>'allowed')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('error', 'Too many calls. Wait a minute.', 'code', 'rate');
  END IF;
  UPDATE mcp_tokens k SET last_used_at = now()
  WHERE k.id = t.id AND (k.last_used_at IS NULL OR k.last_used_at < now() - interval '1 minute');

  v_need := CASE p_tool
    WHEN 'session' THEN 'read' WHEN 'list_workspaces' THEN 'read' WHEN 'list_accounts' THEN 'read'
    WHEN 'list_posts' THEN 'read' WHEN 'get_analytics_summary' THEN 'read' WHEN 'list_queue_slots' THEN 'read'
    WHEN 'create_draft' THEN 'write_drafts' WHEN 'schedule_post' THEN 'schedule' END;
  IF v_need IS NULL THEN
    RETURN jsonb_build_object('error', 'Unknown tool', 'code', 'input');
  END IF;
  IF NOT v_need = ANY (t.scopes) THEN
    RETURN jsonb_build_object('error', 'This key may not do this. Create a key with more access in SocioVik.', 'code', 'scope');
  END IF;

  -- From here on the database sees the key's owner as the signed-in person.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  BEGIN
    v_limit := least(greatest(coalesce((v_args->>'limit')::int, 20), 1), 50);
    v_offset := least(greatest(coalesce((v_args->>'offset')::int, 0), 0), 100000);

    IF p_tool IN ('session', 'list_workspaces') THEN
      SELECT jsonb_build_object('workspaces', jsonb_build_array(jsonb_build_object(
          'id', w.id, 'name', w.name, 'role', public.workspace_role(w.id, v_uid), 'timezone', w.timezone, 'key_access', to_jsonb(t.scopes))))
      INTO v_result FROM workspaces w WHERE w.id = v_ws;

    ELSIF p_tool = 'list_accounts' THEN
      SELECT jsonb_build_object('total', coalesce(max(a.total_count), 0),
          'accounts', coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'platform', a.platform, 'name', a.name, 'username', a.username,
            'status', a.connection_status, 'shared', a.is_shared, 'can_post', a.can_post) ORDER BY lower(a.name), a.id), '[]'::jsonb))
      INTO v_result
      FROM public.list_workspace_accounts(v_ws, nullif(btrim(coalesce(v_args->>'search', '')), ''),
        CASE WHEN nullif(v_args->>'platform', '') IS NULL THEN NULL ELSE ARRAY[v_args->>'platform'] END,
        NULL, NULL, NULL, v_limit, v_offset) a;

    ELSIF p_tool = 'list_posts' THEN
      v_result := public.list_workspace_posts(v_ws, coalesce(nullif(v_args->>'state', ''), 'all'),
        CASE WHEN nullif(v_args->>'account_id', '') IS NULL THEN NULL ELSE ARRAY[(v_args->>'account_id')::uuid] END,
        NULL, CASE WHEN nullif(v_args->>'platform', '') IS NULL THEN NULL ELSE ARRAY[v_args->>'platform'] END,
        NULL, public.mcp_arg_time(v_args, 'from'), public.mcp_arg_time(v_args, 'to'),
        nullif(btrim(coalesce(v_args->>'search', '')), ''), v_limit, v_offset, NULL::uuid[]);
      SELECT jsonb_build_object('counts', v_result->'counts',
          'posts', coalesce(jsonb_agg(jsonb_build_object('id', p->'id', 'state', p->'state', 'platform', p->'platform',
            'account_id', p->'account_id', 'account_name', p->'account_name', 'author_name', p->'author_name',
            'content', p->'content', 'scheduled_at', p->'scheduled_at', 'published_at', p->'published_at',
            'permalink', p->'permalink', 'error_message', p->'error_message') ORDER BY n), '[]'::jsonb))
      INTO v_result FROM jsonb_array_elements(v_result->'posts') WITH ORDINALITY AS x(p, n);

    ELSIF p_tool = 'get_analytics_summary' THEN
      IF NOT public.has_workspace_permission(v_ws, v_uid, 'analytics') THEN
        RAISE EXCEPTION 'Not allowed';
      END IF;
      v_to := coalesce(public.mcp_arg_time(v_args, 'to'), now());
      v_from := coalesce(public.mcp_arg_time(v_args, 'from'), v_to - interval '30 days');
      IF v_from >= v_to OR v_to - v_from > interval '366 days' THEN
        RAISE EXCEPTION 'Choose a period of up to one year';
      END IF;
      WITH usable AS MATERIALIZED (
        SELECT v.account_id FROM public.visible_accounts(v_ws, v_uid) v
      ), posts AS (
        SELECT p.platform, CASE WHEN p.status IN ('scheduled', 'queued', 'publishing') THEN 'scheduled' ELSE p.status END AS status
        FROM publishing_posts p
        WHERE p.workspace_id = v_ws AND p.social_account_id IN (SELECT u.account_id FROM usable u)
          AND p.status IN ('published', 'failed', 'scheduled', 'queued', 'publishing')
          AND CASE WHEN p.status = 'published' THEN coalesce(p.published_at, p.created_at)
                   WHEN p.status = 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at)
                   ELSE coalesce(p.scheduled_at, p.created_at) END >= v_from
          AND CASE WHEN p.status = 'published' THEN coalesce(p.published_at, p.created_at)
                   WHEN p.status = 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at)
                   ELSE coalesce(p.scheduled_at, p.created_at) END < v_to
      ), followers AS (
        SELECT a.id, a.platform, coalesce(nullif(a.account_display_name, ''), a.account_username) AS name, coalesce(m.followers, 0) AS n
        FROM social_accounts a JOIN usable u ON u.account_id = a.id LEFT JOIN account_metrics m ON m.account_id = a.id
      )
      SELECT jsonb_build_object('from', v_from, 'to', v_to,
        'published', (SELECT count(*) FROM posts WHERE status = 'published'),
        'failed', (SELECT count(*) FROM posts WHERE status = 'failed'),
        'scheduled', (SELECT count(*) FROM posts WHERE status = 'scheduled'),
        'by_platform', coalesce((SELECT jsonb_agg(jsonb_build_object('platform', platform, 'published', ok, 'failed', bad, 'scheduled', later) ORDER BY ok DESC, platform)
          FROM (SELECT platform, count(*) FILTER (WHERE status = 'published') AS ok, count(*) FILTER (WHERE status = 'failed') AS bad,
                       count(*) FILTER (WHERE status = 'scheduled') AS later FROM posts GROUP BY platform) s), '[]'::jsonb),
        'accounts', (SELECT count(*) FROM followers),
        'followers', (SELECT coalesce(sum(n), 0) FROM followers),
        'top_accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'platform', platform, 'name', name, 'followers', n) ORDER BY n DESC, id)
          FROM (SELECT * FROM followers ORDER BY n DESC, id LIMIT 10) f), '[]'::jsonb))
      INTO v_result;

    ELSIF p_tool = 'list_queue_slots' THEN
      v_account := (v_args->>'account_id')::uuid;
      SELECT jsonb_build_object('account_id', v_account, 'slots', coalesce(jsonb_agg(s ORDER BY s), '[]'::jsonb))
      INTO v_result
      FROM public.next_queue_slots(v_account, v_ws, least(greatest(coalesce((v_args->>'count')::int, 5), 1), 10), now()) s;

    ELSE  -- create_draft, schedule_post
      v_account := (v_args->>'account_id')::uuid;
      v_content := btrim(coalesce(v_args->>'content', ''));
      SELECT a.platform INTO v_platform FROM social_accounts a WHERE a.id = v_account;
      IF v_platform IS NULL OR public.post_target_refusal(v_uid, v_ws, v_account) IS NOT NULL THEN
        RAISE EXCEPTION 'You cannot post to this account';
      END IF;
      IF v_content = '' THEN
        RAISE EXCEPTION 'Write the text of the post';
      END IF;
      v_max := CASE v_platform WHEN 'twitter' THEN 280 WHEN 'bluesky' THEN 300 WHEN 'threads' THEN 500 WHEN 'mastodon' THEN 500
                               WHEN 'linkedin' THEN 3000 WHEN 'telegram' THEN 4096 ELSE 10000 END;
      IF char_length(v_content) > v_max THEN
        RAISE EXCEPTION 'The text is too long for %: at most % characters', v_platform, v_max;
      END IF;
      IF coalesce(v_args->>'link_url', '') <> '' AND (char_length(v_args->>'link_url') > 2048 OR v_args->>'link_url' !~* '^https?://[^[:space:]]+$') THEN
        RAISE EXCEPTION 'Give the link as a full web address';
      END IF;
      v_at := public.mcp_arg_time(v_args, 'scheduled_at');

      IF p_tool = 'schedule_post' THEN
        IF v_platform IN ('instagram', 'pinterest', 'tiktok', 'youtube') THEN
          RAISE EXCEPTION 'Posts on % need a picture or video. Create a draft and add it in SocioVik.', v_platform;
        END IF;
        IF v_at IS NULL AND coalesce((v_args->>'use_next_slot')::boolean, false) THEN
          SELECT s INTO v_at FROM public.next_queue_slots(v_account, v_ws, 1, now() + interval '5 minutes') s LIMIT 1;
          IF v_at IS NULL THEN
            RAISE EXCEPTION 'This account has no free queue time. Give a time instead.';
          END IF;
        END IF;
        IF v_at IS NULL OR v_at < now() + interval '5 minutes' OR v_at > now() + interval '366 days' THEN
          RAISE EXCEPTION 'Choose a time at least 5 minutes from now and within a year';
        END IF;
      ELSIF v_at IS NOT NULL AND v_at > now() + interval '366 days' THEN
        RAISE EXCEPTION 'Choose a time within a year';
      END IF;

      -- The table's own guard checks again who may post where, and whether approval is needed.
      INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, title, content, link_url, status, scheduled_at, metadata)
      VALUES (v_uid, v_ws, v_account, v_platform, left(btrim(coalesce(v_args->>'title', '')), 200), v_content,
              coalesce(v_args->>'link_url', ''),
              CASE WHEN p_tool = 'schedule_post' AND NOT public.needs_post_approval(v_ws, v_uid) THEN 'scheduled' ELSE 'draft' END,
              v_at, jsonb_build_object('source', 'mcp', 'mcp_key', t.id))
      RETURNING id INTO v_id;
      IF p_tool = 'schedule_post' AND public.needs_post_approval(v_ws, v_uid) THEN
        PERFORM public.submit_posts_for_approval(ARRAY[v_id]);
      END IF;
      SELECT jsonb_build_object('id', p.id, 'platform', p.platform, 'scheduled_at', p.scheduled_at,
          'state', CASE WHEN p.status IN ('scheduled', 'queued') THEN 'scheduled' WHEN p.approval_status = 'pending' THEN 'waiting' ELSE 'draft' END)
      INTO v_result FROM publishing_posts p WHERE p.id = v_id;
    END IF;

    RETURN jsonb_build_object('result', v_result);
  EXCEPTION
    WHEN raise_exception THEN
      RETURN jsonb_build_object('error', SQLERRM, 'code', CASE WHEN SQLERRM IN ('Not allowed', 'You cannot post to this account', 'This post needs approval first') THEN 'denied' ELSE 'input' END);
    WHEN invalid_text_representation OR invalid_datetime_format OR numeric_value_out_of_range OR datetime_field_overflow THEN
      RETURN jsonb_build_object('error', 'Some of the input is not valid', 'code', 'input');
    WHEN OTHERS THEN
      RETURN jsonb_build_object('error', 'Could not do this. Try again.', 'code', 'failed');
  END;
END $$;

REVOKE ALL ON FUNCTION public.create_mcp_token(uuid, text, text[], int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_mcp_tokens(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_mcp_token(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mcp_arg_time(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_call(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_mcp_token(uuid, text, text[], int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_mcp_tokens(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_mcp_token(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_call(text, text, jsonb) TO service_role;
