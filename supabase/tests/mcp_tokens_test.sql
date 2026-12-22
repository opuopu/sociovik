-- Access tests for 20261223260000_mcp_tokens.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1. Key kN is 'svk_' followed by 64 times N.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
CREATE FUNCTION pg_temp.run(p_name text, p_role text, p_claims text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', p_claims, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END,
    p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;
-- A tool call with key kN, as the edge function makes it; p_pick is the JSON path of the answer to compare.
CREATE FUNCTION pg_temp.mc(p_key text, p_tool text, p_args text, p_pick text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT format('SELECT public.mcp_call(encode(sha256(convert_to(%L, ''UTF8'')), ''hex''), %L, %L::jsonb) #>> %L',
    'svk_' || repeat(p_key, 64), p_tool, p_args, p_pick) $$;
CREATE FUNCTION pg_temp.tool(p_name text, p_key text, p_tool text, p_args text, p_pick text, p_expect text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.server(p_name, p_expect, pg_temp.mc(p_key, p_tool, p_args, p_pick)) $$;

-- Creates a key as the signed-in person, then reads the stored row (a later statement sees it).
CREATE FUNCTION pg_temp.new_key_stored() RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE r jsonb := public.create_mcp_token(pg_temp.ids('#f1')::uuid, 'n8n', '{write_drafts}', 90);
BEGIN
  RETURN (SELECT k.token_hash = encode(sha256(convert_to(r->>'token', 'UTF8')), 'hex') AND k.token_hint = right(r->>'token', 4)
            AND k.scopes = '{read,write_drafts}' AND k.name = 'n8n' AND k.expires_at > now() + interval '89 days'
            AND NOT EXISTS (SELECT 1 FROM public.mcp_tokens x WHERE x.token_hash = r->>'token' OR x.name = r->>'token')
          FROM public.mcp_tokens k WHERE k.id = (r->>'id')::uuid);
END $$;

-- 0a owner, 0c content scheduler (needs approval, assigned d1), 0d client without options, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@mcp.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '0c', '0d', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Mcp WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0c', 'content_creator', 'active', '{}'),
      ('#f1', '#0d', 'client', 'active', '{}'), ('#f2', '#0f', 'admin', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id,
        access_token, access_token_encrypted, refresh_token, extra_data, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 'm1', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d2', '#0a', '#f1', 'twitter', 'd2', 'Bravo', 'm2', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d3', '#0a', '#f1', 'instagram', 'd3', 'Charlie', 'm3', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d6', '#0f', '#f2', 'facebook', 'd6', 'Foxtrot', 'm6', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id, added_by) VALUES ('#f1', '#0c', '#d1', '#0a');
    INSERT INTO public.mcp_tokens (id, user_id, workspace_id, name, token_hash, token_hint, scopes, expires_at, revoked_at)
    SELECT k.id::uuid, k.uid::uuid, k.ws::uuid, 'key ' || k.n, encode(sha256(convert_to('svk_' || repeat(k.n, 64), 'UTF8')), 'hex'),
      repeat(k.n, 4), k.scopes::text[], now() + k.life::interval, CASE WHEN k.revoked THEN now() END
    FROM (VALUES
      ('1', '#a1', '#0a', '#f1', '{read,write_drafts,schedule}', '30 days', false),
      ('2', '#a2', '#0c', '#f1', '{read,write_drafts,schedule}', '30 days', false),
      ('3', '#a3', '#0a', '#f1', '{read}', '30 days', false),
      ('4', '#a4', '#0a', '#f1', '{read}', '30 days', true),
      ('5', '#a5', '#0a', '#f1', '{read}', '-1 minute', false),
      ('6', '#a6', '#0d', '#f1', '{read}', '30 days', false),
      ('7', '#a7', '#0f', '#f1', '{read}', '30 days', false),
      ('8', '#a8', '#0a', '#f1', '{read}', '30 days', false)) k(n, id, uid, ws, scopes, life, revoked);
  $q$);

  -- ==================== Table and function rights ====================
  PERFORM pg_temp.expect('members cannot read the key table', '0a', 'no privilege', 'SELECT count(*)::text FROM mcp_tokens');
  PERFORM pg_temp.expect('members cannot add keys directly', '0a', 'no privilege',
    'INSERT INTO mcp_tokens (user_id, workspace_id, name, token_hash, token_hint, scopes, expires_at) VALUES (''#0a'', ''#f1'', ''x'', repeat(''0'', 64), ''0000'', ''{read}'', now() + interval ''1 day'') RETURNING ''x''');
  PERFORM pg_temp.expect('members cannot run tools directly', '0a', 'no privilege', pg_temp.mc('1', 'list_accounts', '{}', '{code}'));
  PERFORM pg_temp.expect('visitors cannot create keys', '', 'no privilege', 'SELECT public.create_mcp_token(''#f1'', ''x'', ''{read}'', 30)::text');

  -- ==================== Creating, listing, revoking ====================
  PERFORM pg_temp.expect('a new key is shown once in full', '0a', 'true',
    'SELECT (public.create_mcp_token(''#f1'', '' Zapier '', ''{write_drafts}'', 30)->>''token'') ~ ''^svk_[0-9a-f]{64}$''');
  PERFORM pg_temp.run('only the hash of a new key is stored, with read added', 'postgres', json_build_object('sub', pg_temp.ids('#0a'), 'role', 'authenticated')::text, 'true',
    'SELECT pg_temp.new_key_stored()::text');
  PERFORM pg_temp.expect('outsiders cannot create keys for a workspace', '0f', 'Not allowed', 'SELECT public.create_mcp_token(''#f1'', ''x'', ''{read}'', 30)::text');
  PERFORM pg_temp.expect('a client without publish gets no write keys', '0d', 'You cannot write posts in this workspace',
    'SELECT public.create_mcp_token(''#f1'', ''x'', ''{schedule}'', 30)::text');
  PERFORM pg_temp.expect('a client gets a read key', '0d', 'true', 'SELECT (public.create_mcp_token(''#f1'', ''x'', NULL, 7) ? ''token'')::text');
  PERFORM pg_temp.expect('unknown access levels are refused', '0a', 'Unknown access level', 'SELECT public.create_mcp_token(''#f1'', ''x'', ''{publish_now}'', 30)::text');
  PERFORM pg_temp.expect('only fixed lifetimes', '0a', 'Choose how long the key works', 'SELECT public.create_mcp_token(''#f1'', ''x'', ''{read}'', 3650)::text');
  PERFORM pg_temp.expect('a name is needed', '0a', 'Give the key a name of up to 60 characters', 'SELECT public.create_mcp_token(''#f1'', ''  '', ''{read}'', 30)::text');
  PERFORM pg_temp.expect('people list only their own keys', '0c', 'key 2', 'SELECT string_agg(name, '','') FROM public.list_mcp_tokens(''#f1'')');
  PERFORM pg_temp.expect('nobody revokes another person''s key', '0c', 'Not allowed', 'SELECT ''ok'' FROM (SELECT public.revoke_mcp_token(''#a1'')) x');

  -- ==================== Which keys work ====================
  PERFORM pg_temp.tool('a revoked key does not work', '4', 'list_accounts', '{}', '{code}', 'auth');
  PERFORM pg_temp.tool('an expired key does not work', '5', 'list_accounts', '{}', '{code}', 'auth');
  PERFORM pg_temp.tool('a key of somebody who is not a member does not work', '7', 'list_accounts', '{}', '{code}', 'auth');
  PERFORM pg_temp.server('a made-up hash does not work', 'auth', 'SELECT public.mcp_call(repeat(''0'', 64), ''list_accounts'', ''{}'') ->> ''code''');
  PERFORM pg_temp.server('a malformed hash does not work', 'auth', 'SELECT public.mcp_call(''svk_x'', ''list_accounts'', ''{}'') ->> ''code''');
  PERFORM pg_temp.tool('unknown tools are refused', '1', 'post_now', '{}', '{code}', 'input');
  PERFORM pg_temp.server('the last use is saved', 'true', 'SELECT (last_used_at IS NOT NULL)::text FROM mcp_tokens WHERE id = ''#a1''');
  PERFORM pg_temp.server('the 121st call in a minute is refused', '1',
    format('SELECT count(*)::text FROM generate_series(1, 121) g WHERE public.mcp_call(%L, ''list_workspaces'', ''{}'') ->> ''code'' = ''rate''',
      encode(sha256(convert_to('svk_' || repeat('8', 64), 'UTF8')), 'hex')));

  -- ==================== Reading, with the person's rights ====================
  PERFORM pg_temp.tool('the workspace of the key', '2', 'list_workspaces', '{}', '{result,workspaces,0,role}', 'content_creator');
  PERFORM pg_temp.tool('the owner sees all accounts of the team', '1', 'list_accounts', '{}', '{result,total}', '3');
  PERFORM pg_temp.tool('a scheduler sees only assigned accounts', '2', 'list_accounts', '{}', '{result,accounts,0,name}', 'Alpha');
  PERFORM pg_temp.tool('... and nothing else', '2', 'list_accounts', '{}', '{result,total}', '1');
  PERFORM pg_temp.server('account results carry no secrets', 'false',
    'SELECT (public.mcp_call(encode(sha256(convert_to(''svk_'' || repeat(''1'', 64), ''UTF8'')), ''hex''), ''list_accounts'', ''{}'')::text LIKE ''%SECRETVALUE%'')::text');
  PERFORM pg_temp.tool('a client without options sees no accounts', '6', 'list_accounts', '{}', '{result,total}', '0');
  PERFORM pg_temp.tool('a client without publish cannot list posts', '6', 'list_posts', '{}', '{code}', 'denied');
  PERFORM pg_temp.tool('a client without analytics gets no summary', '6', 'get_analytics_summary', '{}', '{code}', 'denied');
  PERFORM pg_temp.tool('the owner gets a summary', '1', 'get_analytics_summary', '{}', '{result,accounts}', '3');
  PERFORM pg_temp.tool('a period longer than a year is refused', '1', 'get_analytics_summary', '{"from":"2020-01-01T00:00:00Z"}', '{error}', 'Choose a period of up to one year');
  PERFORM pg_temp.tool('a wrong time is refused', '1', 'list_posts', '{"from":"soon"}', '{code}', 'input');
  PERFORM pg_temp.tool('queue times of an account one may use', '1', 'list_queue_slots', pg_temp.ids('{"account_id":"#d1"}'), '{code}', NULL);
  PERFORM pg_temp.tool('no queue times of another team''s account', '1', 'list_queue_slots', pg_temp.ids('{"account_id":"#d6"}'), '{code}', 'denied');

  -- ==================== Writing ====================
  PERFORM pg_temp.tool('a read key cannot write drafts', '3', 'create_draft', pg_temp.ids('{"account_id":"#d1","content":"Hi"}'), '{code}', 'scope');
  PERFORM pg_temp.tool('a read key cannot schedule', '3', 'schedule_post', pg_temp.ids('{"account_id":"#d1","content":"Hi","scheduled_at":"2030-01-01T00:00:00Z"}'), '{code}', 'scope');
  PERFORM pg_temp.tool('the owner writes a draft', '1', 'create_draft', pg_temp.ids('{"account_id":"#d1","content":"Hello"}'), '{result,state}', 'draft');
  PERFORM pg_temp.tool('no drafts for another team''s account', '1', 'create_draft', pg_temp.ids('{"account_id":"#d6","content":"Hello"}'), '{error}', 'You cannot post to this account');
  PERFORM pg_temp.tool('a scheduler cannot write for an account not assigned', '2', 'create_draft', pg_temp.ids('{"account_id":"#d2","content":"Hello"}'), '{code}', 'denied');
  PERFORM pg_temp.tool('an empty text is refused', '1', 'create_draft', pg_temp.ids('{"account_id":"#d1","content":"  "}'), '{code}', 'input');
  PERFORM pg_temp.server('drafts are saved as the key''s owner', '1',
    'SELECT count(*)::text FROM publishing_posts WHERE user_id = ''#0a'' AND metadata->>''source'' = ''mcp'' AND status = ''draft''');
  PERFORM pg_temp.tool('the owner schedules a post', '1', 'schedule_post',
    pg_temp.ids(format('{"account_id":"#d1","content":"Later","scheduled_at":"%s"}', now() + interval '1 day')), '{result,state}', 'scheduled');
  PERFORM pg_temp.tool('never now', '1', 'schedule_post',
    pg_temp.ids(format('{"account_id":"#d1","content":"Now","scheduled_at":"%s"}', now())), '{error}', 'Choose a time at least 5 minutes from now and within a year');
  PERFORM pg_temp.tool('never without a time', '1', 'schedule_post', pg_temp.ids('{"account_id":"#d1","content":"Now"}'), '{code}', 'input');
  PERFORM pg_temp.tool('no text-only posts on Instagram', '1', 'schedule_post',
    pg_temp.ids(format('{"account_id":"#d3","content":"Pic","scheduled_at":"%s"}', now() + interval '1 day')), '{code}', 'input');
  PERFORM pg_temp.tool('texts too long for X are refused', '1', 'schedule_post',
    pg_temp.ids(format('{"account_id":"#d2","content":"%s","scheduled_at":"%s"}', repeat('x', 281), now() + interval '1 day')), '{code}', 'input');
  PERFORM pg_temp.tool('a scheduler''s post waits for approval', '2', 'schedule_post',
    pg_temp.ids(format('{"account_id":"#d1","content":"Review me","scheduled_at":"%s"}', now() + interval '1 day')), '{result,state}', 'waiting');
  PERFORM pg_temp.server('... and is not scheduled', 'draft pending',
    'SELECT status || '' '' || approval_status FROM publishing_posts WHERE user_id = ''#0c'' AND content = ''Review me''');
  PERFORM pg_temp.server('a failed tool saves nothing', '0', 'SELECT count(*)::text FROM publishing_posts WHERE content IN (''Pic'', ''Now'')');

  -- ==================== Revoking works at once ====================
  PERFORM pg_temp.expect('the owner revokes a key', '0a', 'ok', 'SELECT ''ok'' FROM (SELECT public.revoke_mcp_token(''#a3'')) x');
  PERFORM pg_temp.tool('a key revoked a moment ago does not work', '3', 'list_accounts', '{}', '{code}', 'auth');
  UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = pg_temp.ids('#0c')::uuid;
  PERFORM pg_temp.tool('a suspended member''s key does not work', '2', 'list_accounts', '{}', '{code}', 'auth');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
