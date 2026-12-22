-- Access tests for 20261224040000_mcp_oauth.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1. Tokens are named (A1, R1, ...):
-- the database only ever gets their SHA-256, as from the edge function.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT pg_temp.ids('#' || p)::uuid $$;
CREATE FUNCTION pg_temp.h(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
-- The S256 challenge of a verifier (RFC 7636).
CREATE FUNCTION pg_temp.ch(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT translate(rtrim(encode(sha256(convert_to(p, 'UTF8')), 'base64'), '='), '+/', '-_') $$;
CREATE FUNCTION pg_temp.chk(p_name text, p_got text, p_expect text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, p_got IS NOT DISTINCT FROM p_expect,
    CASE WHEN p_got IS DISTINCT FROM p_expect THEN 'got ' || coalesce(p_got, 'null') ELSE '' END) $$;

-- Runs SQL as a database role with the given sign-in, to test rights.
CREATE FUNCTION pg_temp.run(p_name text, p_role text, p_claims text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  -- mcp_call leaves request.jwt.claim.sub set for the rest of the transaction, and auth.uid() reads it first.
  PERFORM set_config('request.jwt.claim.sub', '', true);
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
  PERFORM pg_temp.chk(p_name, r, p_expect);
END $$;
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END,
    CASE WHEN p_uid = '' THEN '{"role":"anon"}' ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END,
    p_expect, p_sql) $$;
CREATE FUNCTION pg_temp.server(p_name text, p_expect text, p_sql text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.run(p_name, 'service_role', '{"role":"service_role"}', p_expect, p_sql) $$;

-- The person says yes on the consent page; gives the code, or the refusal.
CREATE FUNCTION pg_temp.code(p_uid text, p_ws text, p_scopes text[], p_client text DEFAULT 'c1',
    p_redirect text DEFAULT 'https://chat.example/cb', p_verifier text DEFAULT repeat('v', 43), p_resource text DEFAULT 'https://mcp.example/mcp')
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_uid), 'role', 'authenticated')::text, true);
  BEGIN
    r := public.mcp_oauth_approve(pg_temp.id(p_client), p_redirect, pg_temp.ch(p_verifier), pg_temp.id(p_ws), p_scopes, p_resource)->>'code';
  EXCEPTION WHEN OTHERS THEN
    r := SQLERRM;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN r;
END $$;
-- The app swaps the code. Gives the error code, or the access levels.
CREATE FUNCTION pg_temp.swap(p_code text, p_access text, p_refresh text, p_client text DEFAULT 'c1',
    p_redirect text DEFAULT 'https://chat.example/cb', p_verifier text DEFAULT repeat('v', 43), p_resource text DEFAULT 'https://mcp.example/mcp')
RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(a->>'error', array_to_string(ARRAY(SELECT jsonb_array_elements_text(a->'scopes')), ' '))
  FROM public.mcp_oauth_exchange_code(pg_temp.h(p_code), pg_temp.id(p_client), p_redirect, pg_temp.ch(p_verifier), p_resource,
         pg_temp.h(p_access), pg_temp.h(p_refresh), 'test') a $$;
CREATE FUNCTION pg_temp.renew(p_old text, p_access text, p_new text, p_scopes text[] DEFAULT NULL, p_client text DEFAULT 'c1')
RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(a->>'error', array_to_string(ARRAY(SELECT jsonb_array_elements_text(a->'scopes')), ' '))
  FROM public.mcp_oauth_refresh(pg_temp.h(p_old), pg_temp.id(p_client), p_scopes, pg_temp.h(p_access), pg_temp.h(p_new), 'test') a $$;
-- A tool call with a token; p_pick is the JSON path of the answer to compare.
CREATE FUNCTION pg_temp.call(p_token text, p_tool text, p_args text, p_pick text) RETURNS text LANGUAGE sql AS $$
  SELECT public.mcp_call(pg_temp.h(p_token), p_tool, pg_temp.ids(p_args)::jsonb) #>> p_pick::text[] $$;
-- A whole sign-in: yes, then swap. Gives what the swap gives.
CREATE FUNCTION pg_temp.connect(p_uid text, p_ws text, p_scopes text[], p_access text, p_refresh text, p_client text DEFAULT 'c1')
RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.swap(pg_temp.code(p_uid, p_ws, p_scopes, p_client), p_access, p_refresh, p_client) $$;

-- 0a owner, 0c content scheduler (assigned d1 only), 0d client without options, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.id(x), 'u' || x || '@mcpoauth.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '0c', '0d', '0f']) x;
DO $$
DECLARE
  v text;
  v2 text;
  post text := '{"account_id":"#d1","content":"x","scheduled_at":"2030-01-01T00:00:00Z"}';
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Oauth WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0c', 'content_creator', 'active', '{}'),
      ('#f1', '#0d', 'client', 'active', '{}'), ('#f2', '#0f', 'admin', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id,
        access_token, access_token_encrypted, refresh_token, extra_data, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 'm1', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d2', '#0a', '#f1', 'twitter', 'd2', 'Bravo', 'm2', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id, added_by) VALUES ('#f1', '#0c', '#d1', '#0a');
    INSERT INTO public.mcp_oauth_clients (id, name, redirect_uris, client_uri) VALUES
      ('#c1', 'Chat App', '{https://chat.example/cb,http://127.0.0.1:3000/cb}', 'https://chat.example'),
      ('#c2', 'Other App', '{https://other.example/cb}', NULL);
    INSERT INTO public.mcp_tokens (id, user_id, workspace_id, name, token_hash, token_hint, scopes, expires_at)
    VALUES ('#a1', '#0a', '#f1', 'key 1', encode(sha256(convert_to('svk_' || repeat('1', 64), 'UTF8')), 'hex'), '1111', '{read}', now() + interval '30 days');
  $q$);

  -- ==================== Table and function rights ====================
  PERFORM pg_temp.expect('members cannot read connections', '0a', 'no privilege', 'SELECT count(*)::text FROM mcp_oauth_grants');
  PERFORM pg_temp.expect('members cannot read tokens', '0a', 'no privilege', 'SELECT count(*)::text FROM mcp_oauth_tokens');
  PERFORM pg_temp.expect('members cannot read codes', '0a', 'no privilege', 'SELECT count(*)::text FROM mcp_oauth_codes');
  PERFORM pg_temp.expect('members cannot change apps', '0a', 'no privilege', 'UPDATE mcp_oauth_clients SET redirect_uris = ''{https://evil.example/cb}'' RETURNING ''x''');
  PERFORM pg_temp.expect('members cannot swap codes themselves', '0a', 'no privilege',
    'SELECT public.mcp_oauth_exchange_code(repeat(''0'', 64), ''#c1'', NULL, ''x'', ''x'', repeat(''1'', 64), repeat(''2'', 64), ''x'')::text');
  PERFORM pg_temp.expect('members cannot refresh themselves', '0a', 'no privilege',
    'SELECT public.mcp_oauth_refresh(repeat(''0'', 64), ''#c1'', NULL, repeat(''1'', 64), repeat(''2'', 64), ''x'')::text');
  PERFORM pg_temp.expect('members cannot register apps in the database', '0a', 'no privilege',
    'SELECT public.mcp_oauth_register(''x'', ''{https://a.example/cb}'', NULL, ''x'')::text');
  PERFORM pg_temp.expect('members still cannot run tools directly', '0a', 'no privilege', 'SELECT public.mcp_call(repeat(''0'', 64), ''list_accounts'', ''{}'')::text');
  PERFORM pg_temp.expect('visitors cannot see the consent data', '', 'no privilege', 'SELECT public.mcp_oauth_consent_info(''#c1'', ''https://chat.example/cb'')::text');
  PERFORM pg_temp.expect('visitors cannot say yes', '', 'no privilege',
    'SELECT public.mcp_oauth_approve(''#c1'', ''https://chat.example/cb'', repeat(''a'', 43), ''#f1'', ''{read}'', NULL)::text');
  PERFORM pg_temp.expect('visitors cannot list connections', '', 'no privilege', 'SELECT count(*)::text FROM public.list_mcp_oauth_grants(''#f1'')');

  -- ==================== Return addresses ====================
  PERFORM pg_temp.chk('addresses an app may register', (SELECT string_agg(public.mcp_oauth_redirect_ok(u)::text, ',' ORDER BY n) FROM unnest(ARRAY[
      'https://chat.example/cb', 'https://chat.example:8443/a?x=1', 'http://localhost:3334/callback', 'http://127.0.0.1/cb', 'http://[::1]:9000/cb',
      'cursor://anysphere.cursor-mcp/oauth/callback']) WITH ORDINALITY x(u, n)), rtrim(repeat('true,', 6), ','));
  PERFORM pg_temp.chk('addresses an app may not register', (SELECT string_agg(public.mcp_oauth_redirect_ok(u)::text, ',' ORDER BY n) FROM unnest(ARRAY[
      'http://chat.example/cb', 'http://localhost.evil.example/cb', 'http://127.0.0.1.evil.example/cb', 'https://user:pw@chat.example/cb',
      'https://chat.example@evil.example/cb', 'https://chat.example/cb#frag', 'https://chat.example/a b', E'https://chat.example\\@evil.example',
      'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'myapp://cb', '//evil.example/cb', 'https://', E'https://chat.example/cb\nx',
      'https://chat.example/' || repeat('a', 500), '', NULL]) WITH ORDINALITY x(u, n)), rtrim(repeat('false,', 18), ','));
  PERFORM pg_temp.chk('a return address must match letter for letter', (SELECT string_agg(public.mcp_oauth_redirect_matches('{https://chat.example/cb,http://127.0.0.1:3000/cb}', u)::text, ',' ORDER BY n) FROM unnest(ARRAY[
      'https://chat.example/cb', 'https://chat.example/cb/', 'https://chat.example/cb?x=1', 'https://chat.example/CB', 'https://chat.example:444/cb',
      'https://chat.example.evil.example/cb', 'https://evil.example/cb', 'https://chat.example/cb/../x', NULL]) WITH ORDINALITY x(u, n)),
    'true,' || rtrim(repeat('false,', 8), ','));
  PERFORM pg_temp.chk('only the port of an address on the own computer may differ', (SELECT string_agg(public.mcp_oauth_redirect_matches('{https://chat.example/cb,http://127.0.0.1:3000/cb}', u)::text, ',' ORDER BY n) FROM unnest(ARRAY[
      'http://127.0.0.1:3000/cb', 'http://127.0.0.1:51234/cb', 'http://127.0.0.1/cb', 'http://127.0.0.1:51234/other', 'http://localhost:3000/cb',
      'http://127.0.0.1:3000.evil.example/cb', 'https://127.0.0.1:3000/cb']) WITH ORDINALITY x(u, n)),
    'true,true,true,false,false,false,false');

  -- ==================== Apps register themselves ====================
  PERFORM pg_temp.server('the server registers an app', 'ChatGPT',
    'SELECT public.mcp_oauth_register(E'' Chat\x07GPT '', ''{https://chatgpt.example/cb,https://chatgpt.example/cb}'', ''https://chatgpt.example'', ''reg1'')->>''client_name''');
  PERFORM pg_temp.chk('... once per address, with its site', (SELECT cardinality(redirect_uris)::text || ' ' || client_uri FROM public.mcp_oauth_clients WHERE name = 'ChatGPT'), '1 https://chatgpt.example');
  PERFORM pg_temp.chk('a script address is refused', public.mcp_oauth_register('x', '{https://ok.example/cb,javascript:alert(1)}', NULL, 'reg1')->>'error', 'invalid_redirect_uri');
  PERFORM pg_temp.chk('a plain http address is refused', public.mcp_oauth_register('x', '{http://ok.example/cb}', NULL, 'reg1')->>'error', 'invalid_redirect_uri');
  PERFORM pg_temp.chk('no address is refused', public.mcp_oauth_register('x', '{}', NULL, 'reg1')->>'error', 'invalid_redirect_uri');
  PERFORM pg_temp.chk('an app without a name gets one, a script site is dropped',
    (SELECT (r->>'client_name') || '|' || coalesce(r->>'client_uri', 'none') FROM public.mcp_oauth_register('', '{http://localhost:1/cb}', 'javascript:alert(1)', 'reg1') r), 'App without a name|none');
  PERFORM pg_temp.chk('the 21st registration in an hour from one caller is refused',
    (SELECT count(*)::text FROM generate_series(1, 21) g WHERE public.mcp_oauth_register('n' || g, '{https://n.example/cb}', NULL, 'reg2')->>'error' = 'rate'), '1');
  INSERT INTO public.mcp_oauth_clients (id, name, redirect_uris, created_at) VALUES (pg_temp.id('c9'), 'Stale', '{https://s.example/cb}', now() - interval '91 days');
  UPDATE public.mcp_oauth_clients SET created_at = now() - interval '91 days' WHERE id = pg_temp.id('c2');
  v := pg_temp.swap(pg_temp.code('0f', 'f2', '{read}', 'c2', 'https://other.example/cb'), 'A-keep', 'R-keep', 'c2', 'https://other.example/cb');
  PERFORM pg_temp.chk('an outsider connects an app to the own workspace', v, 'read');
  PERFORM public.mcp_oauth_register('fresh', '{https://f.example/cb}', NULL, 'reg3');
  PERFORM pg_temp.chk('old apps nobody connected are cleared, connected ones stay',
    (SELECT string_agg(name, ',' ORDER BY name) FROM public.mcp_oauth_clients WHERE id IN (pg_temp.id('c9'), pg_temp.id('c2'))), 'Other App');
  UPDATE public.mcp_oauth_clients SET redirect_uris = '{https://chat.example/cb,http://127.0.0.1:3000/cb}' WHERE id = pg_temp.id('c2');

  -- ==================== The consent page ====================
  PERFORM pg_temp.expect('the owner sees the app and own workspaces', '0a', 'Chat App|https://chat.example|Oauth WS:true',
    'SELECT (i->>''name'') || ''|'' || (i->>''site'') || ''|'' || (SELECT string_agg((w->>''name'') || '':'' || (w->>''can_write''), '','') FROM jsonb_array_elements(i->''workspaces'') w) FROM public.mcp_oauth_consent_info(''#c1'', ''https://chat.example/cb'') i');
  PERFORM pg_temp.expect('a client without publish sees it may not write', '0d', 'Oauth WS:false',
    'SELECT (SELECT string_agg((w->>''name'') || '':'' || (w->>''can_write''), '','') FROM jsonb_array_elements(i->''workspaces'') w) FROM public.mcp_oauth_consent_info(''#c1'', ''https://chat.example/cb'') i');
  PERFORM pg_temp.expect('an outsider sees only own workspaces', '0f', 'Other WS',
    'SELECT (SELECT string_agg(w->>''name'', '','') FROM jsonb_array_elements(i->''workspaces'') w) FROM public.mcp_oauth_consent_info(''#c1'', ''https://chat.example/cb'') i');
  PERFORM pg_temp.expect('an unknown app is refused', '0a', 'SocioVik does not know this app', 'SELECT public.mcp_oauth_consent_info(''#ee'', ''https://chat.example/cb'')::text');
  PERFORM pg_temp.expect('an address the app did not register is refused', '0a', 'The app gave a return address it did not register',
    'SELECT public.mcp_oauth_consent_info(''#c1'', ''https://evil.example/cb'')::text');

  PERFORM pg_temp.expect('a member says yes and gets a code', '0a', 'true',
    'SELECT ((public.mcp_oauth_approve(''#c1'', ''https://chat.example/cb'', repeat(''a'', 43), ''#f1'', ''{schedule}'', NULL)->>''code'') ~ ''^svc_[0-9a-f]{64}$'')::text');
  v := pg_temp.code('0a', 'f1', '{write_drafts}');
  PERFORM pg_temp.chk('only the hash of the code is stored, with read added, for 5 minutes',
    (SELECT (c.scopes = '{read,write_drafts}' AND c.expires_at BETWEEN now() + interval '4 minutes' AND now() + interval '5 minutes' AND c.used_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM public.mcp_oauth_codes x WHERE x.code_hash = v))::text
     FROM public.mcp_oauth_codes c WHERE c.code_hash = pg_temp.h(v)), 'true');
  PERFORM pg_temp.chk('an outsider cannot connect an app to a workspace', pg_temp.code('0f', 'f1', '{read}'), 'Not allowed');
  PERFORM pg_temp.chk('a client without publish cannot allow writing', pg_temp.code('0d', 'f1', '{read,schedule}'), 'You cannot write posts in this workspace');
  PERFORM pg_temp.chk('unknown access levels are refused', pg_temp.code('0a', 'f1', '{publish_now}'), 'Unknown access level');
  PERFORM pg_temp.chk('no code for an address the app did not register', pg_temp.code('0a', 'f1', '{read}', 'c1', 'https://evil.example/cb'), 'The app gave a return address it did not register');
  PERFORM pg_temp.chk('no code for an unknown app', pg_temp.code('0a', 'f1', '{read}', 'ee'), 'SocioVik does not know this app');
  PERFORM pg_temp.expect('no code without a proof of the right shape', '0a', 'The app did not send a valid proof',
    'SELECT public.mcp_oauth_approve(''#c1'', ''https://chat.example/cb'', ''plain-short'', ''#f1'', ''{read}'', NULL)::text');

  -- ==================== Swapping the code (PKCE) ====================
  PERFORM pg_temp.chk('a wrong proof gets nothing', pg_temp.swap(v, 'A0', 'R0', 'c1', 'https://chat.example/cb', repeat('w', 43)), 'invalid_grant');
  PERFORM pg_temp.chk('another app gets nothing', pg_temp.swap(v, 'A0', 'R0', 'c2'), 'invalid_grant');
  PERFORM pg_temp.chk('another return address gets nothing', pg_temp.swap(v, 'A0', 'R0', 'c1', 'https://chat.example/cb/'), 'invalid_grant');
  PERFORM pg_temp.chk('another server gets nothing', pg_temp.swap(v, 'A0', 'R0', 'c1', 'https://chat.example/cb', repeat('v', 43), 'https://elsewhere.example/mcp'), 'invalid_target');
  PERFORM pg_temp.chk('a made-up code gets nothing', pg_temp.swap('svc_' || repeat('0', 64), 'A0', 'R0'), 'invalid_grant');
  PERFORM pg_temp.chk('... and none of that made a connection', (SELECT count(*)::text FROM public.mcp_oauth_grants WHERE user_id = pg_temp.id('0a')), '0');
  PERFORM pg_temp.server('the server swaps the code with the right proof', 'read write_drafts', format(
    'SELECT array_to_string(ARRAY(SELECT jsonb_array_elements_text(a->''scopes'')), '' '') FROM public.mcp_oauth_exchange_code(%L, ''#c1'', ''https://chat.example/cb'', %L, ''https://mcp.example/mcp'', %L, %L, ''test'') a',
    pg_temp.h(v), pg_temp.ch(repeat('v', 43)), pg_temp.h('A1'), pg_temp.h('R1')));
  PERFORM pg_temp.chk('tokens are stored as hashes: access 1 hour, refresh 30 days',
    (SELECT string_agg(kind || ':' || (token_hash ~ '^[0-9a-f]{64}$' AND token_hash NOT IN ('A1', 'R1'))::text || ':' ||
        (expires_at BETWEEN now() + CASE kind WHEN 'access' THEN interval '59 minutes' ELSE interval '29 days' END
                        AND now() + CASE kind WHEN 'access' THEN interval '1 hour' ELSE interval '30 days' END)::text, ',' ORDER BY kind)
     FROM public.mcp_oauth_tokens WHERE token_hash IN (pg_temp.h('A1'), pg_temp.h('R1'))), 'access:true:true,refresh:true:true');

  -- ==================== Tools with an app token ====================
  PERFORM pg_temp.server('the server runs a tool with an app token', 'owner', format('SELECT public.mcp_call(%L, ''list_workspaces'', ''{}'') #>> ''{result,workspaces,0,role}''', pg_temp.h('A1')));
  PERFORM pg_temp.chk('the token carries the allowed access', pg_temp.call('A1', 'list_workspaces', '{}', '{result,workspaces,0,key_access}'), '["read", "write_drafts"]');
  PERFORM pg_temp.chk('the app sees the person''s accounts', pg_temp.call('A1', 'list_accounts', '{}', '{result,total}'), '2');
  PERFORM pg_temp.chk('results carry no secrets', (public.mcp_call(pg_temp.h('A1'), 'list_accounts', '{}')::text LIKE '%SECRETVALUE%')::text, 'false');
  PERFORM pg_temp.chk('the app writes a draft', pg_temp.call('A1', 'create_draft', '{"account_id":"#d1","content":"From app"}', '{result,state}'), 'draft');
  PERFORM pg_temp.chk('... saved as the person, marked with the connection',
    (SELECT (p.user_id = pg_temp.id('0a') AND p.metadata->>'mcp_app' = (SELECT g.id::text FROM public.mcp_oauth_grants g WHERE g.user_id = pg_temp.id('0a')) AND NOT p.metadata ? 'mcp_key')::text
     FROM public.publishing_posts p WHERE p.content = 'From app'), 'true');
  PERFORM pg_temp.chk('the app cannot schedule without that access', pg_temp.call('A1', 'schedule_post', post, '{code}'), 'scope');
  PERFORM pg_temp.chk('... and is told to connect again', pg_temp.call('A1', 'schedule_post', post, '{error}'), 'This app may not do this. Connect it again and allow more.');
  PERFORM pg_temp.chk('a refresh token is no access token', pg_temp.call('R1', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.chk('the last use is saved on the connection', (SELECT (last_used_at IS NOT NULL)::text FROM public.mcp_oauth_grants WHERE user_id = pg_temp.id('0a')), 'true');
  PERFORM pg_temp.chk('personal keys work as before', public.mcp_call(pg_temp.h('svk_' || repeat('1', 64)), 'list_workspaces', '{}') #>> '{result,workspaces,0,key_access}', '["read"]');
  PERFORM pg_temp.chk('... with their own refusal text', public.mcp_call(pg_temp.h('svk_' || repeat('1', 64)), 'create_draft', '{}') ->> 'error', 'This key may not do this. Create a key with more access in SocioVik.');
  PERFORM pg_temp.chk('a scheduler''s app sees only what the scheduler may', pg_temp.connect('0c', 'f1', '{read}', 'A-c', 'R-c') || ' ' || pg_temp.call('A-c', 'list_accounts', '{}', '{result,total}'), 'read 1');
  PERFORM pg_temp.chk('a client connects an app with read', pg_temp.connect('0d', 'f1', '{read}', 'A-d', 'R-d'), 'read');
  PERFORM pg_temp.chk('... which cannot list posts', pg_temp.call('A-d', 'list_posts', '{}', '{code}'), 'denied');
  PERFORM pg_temp.chk('... and sees no accounts', pg_temp.call('A-d', 'list_accounts', '{}', '{result,total}'), '0');

  -- ==================== A code works once ====================
  PERFORM pg_temp.chk('a code used twice gets nothing', pg_temp.swap(v, 'A1b', 'R1b'), 'invalid_grant');
  PERFORM pg_temp.chk('... and ends what the first use gave', pg_temp.call('A1', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.chk('... the refresh token too', pg_temp.renew('R1', 'A1c', 'R1c'), 'invalid_grant');
  v := pg_temp.code('0a', 'f1', '{read}');
  UPDATE public.mcp_oauth_codes SET expires_at = now() - interval '1 second' WHERE code_hash = pg_temp.h(v);
  PERFORM pg_temp.chk('a code older than 5 minutes gets nothing', pg_temp.swap(v, 'A0', 'R0'), 'invalid_grant');
  v := pg_temp.code('0a', 'f1', '{read}', 'c1', 'http://127.0.0.1:50001/cb');
  PERFORM pg_temp.chk('a code for one port is not swapped with another', pg_temp.swap(v, 'A0', 'R0', 'c1', 'http://127.0.0.1:50002/cb'), 'invalid_grant');
  PERFORM pg_temp.chk('... but with none named', pg_temp.swap(v, 'A-p', 'R-p', 'c1', NULL), 'read');

  -- ==================== Refresh: new pair each time ====================
  PERFORM pg_temp.chk('sign in with all access', pg_temp.connect('0a', 'f1', '{read,write_drafts,schedule}', 'A2', 'R2'), 'read schedule write_drafts');
  PERFORM pg_temp.chk('connecting the same app again replaced the old connection',
    (SELECT count(*)::text FROM public.mcp_oauth_grants WHERE user_id = pg_temp.id('0a') AND client_id = pg_temp.id('c1') AND revoked_at IS NULL), '1');
  PERFORM pg_temp.chk('... whose token stopped', pg_temp.call('A-p', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.server('the server refreshes', 'read schedule write_drafts', format(
    'SELECT array_to_string(ARRAY(SELECT jsonb_array_elements_text(a->''scopes'')), '' '') FROM public.mcp_oauth_refresh(%L, ''#c1'', NULL, %L, %L, ''test'') a',
    pg_temp.h('R2'), pg_temp.h('A3'), pg_temp.h('R3')));
  PERFORM pg_temp.chk('the new access token works', pg_temp.call('A3', 'list_accounts', '{}', '{result,total}'), '2');
  PERFORM pg_temp.chk('the old refresh token is marked used, the new one is not',
    (SELECT string_agg((used_at IS NOT NULL)::text, ',' ORDER BY (used_at IS NULL)) FROM public.mcp_oauth_tokens WHERE token_hash IN (pg_temp.h('R2'), pg_temp.h('R3'))), 'true,false');
  PERFORM pg_temp.chk('another app cannot refresh with it', pg_temp.renew('R3', 'A0', 'R0', NULL, 'c2'), 'invalid_grant');
  PERFORM pg_temp.chk('an access token cannot refresh', pg_temp.renew('A3', 'A0', 'R0'), 'invalid_grant');
  PERFORM pg_temp.chk('... and neither try ended the connection', pg_temp.call('A3', 'list_accounts', '{}', '{result,total}'), '2');

  -- ==================== Refresh: less access, never more ====================
  PERFORM pg_temp.chk('a refresh may ask for less; read stays', pg_temp.renew('R3', 'A4', 'R4', '{write_drafts}'), 'read write_drafts');
  PERFORM pg_temp.chk('the smaller token cannot schedule', pg_temp.call('A4', 'schedule_post', post, '{code}'), 'scope');
  PERFORM pg_temp.chk('... but can write drafts', pg_temp.call('A4', 'create_draft', '{"account_id":"#d1","content":"Small"}', '{result,state}'), 'draft');
  PERFORM pg_temp.chk('asking for nothing gives all that was allowed', pg_temp.renew('R4', 'A5', 'R5'), 'read schedule write_drafts');
  v := pg_temp.connect('0a', 'f1', '{read}', 'A6', 'R6', 'c2');
  PERFORM pg_temp.chk('a second app connects with read only', v, 'read');
  PERFORM pg_temp.chk('a refresh never gets more than the person allowed', pg_temp.renew('R6', 'A0', 'R0', '{read,schedule}', 'c2'), 'invalid_scope');
  PERFORM pg_temp.chk('unknown access levels are refused on refresh', pg_temp.renew('R6', 'A0', 'R0', '{admin}', 'c2'), 'invalid_scope');
  PERFORM pg_temp.chk('... and neither used up the refresh token', pg_temp.renew('R6', 'A7', 'R7', '{read}', 'c2'), 'read');
  UPDATE public.workspace_members SET role = 'client', permissions = '{}' WHERE workspace_id = pg_temp.id('f1') AND user_id = pg_temp.id('0c');
  PERFORM pg_temp.chk('when the person loses a right, the app loses it at once', pg_temp.call('A-c', 'list_posts', '{}', '{code}'), 'denied');

  -- ==================== Replay ====================
  PERFORM pg_temp.chk('an old refresh token gets nothing', pg_temp.renew('R2', 'A8', 'R8'), 'invalid_grant');
  PERFORM pg_temp.chk('... and ends the connection', (SELECT (revoked_at IS NOT NULL)::text FROM public.mcp_oauth_grants g WHERE g.user_id = pg_temp.id('0a') AND g.client_id = pg_temp.id('c1') AND g.scopes = '{read,schedule,write_drafts}'), 'true');
  PERFORM pg_temp.chk('... the newest refresh token stops', pg_temp.renew('R5', 'A9', 'R9'), 'invalid_grant');
  PERFORM pg_temp.chk('... the newest access token stops', pg_temp.call('A5', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.chk('... no token of it is left', (SELECT count(*)::text FROM public.mcp_oauth_tokens t JOIN public.mcp_oauth_grants g ON g.id = t.grant_id WHERE g.user_id = pg_temp.id('0a') AND g.client_id = pg_temp.id('c1')), '0');
  PERFORM pg_temp.chk('... the other app''s connection is untouched', pg_temp.call('A7', 'list_accounts', '{}', '{result,total}'), '2');

  -- ==================== Time ====================
  UPDATE public.mcp_oauth_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = pg_temp.h('A7');
  PERFORM pg_temp.chk('an access token older than an hour stops', pg_temp.call('A7', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.chk('... and a refresh gives a working one', pg_temp.renew('R7', 'A10', 'R10', NULL, 'c2') || ' ' || pg_temp.call('A10', 'list_accounts', '{}', '{result,total}'), 'read 2');
  PERFORM pg_temp.chk('... and clears the expired one', (SELECT count(*)::text FROM public.mcp_oauth_tokens WHERE token_hash = pg_temp.h('A7')), '0');
  UPDATE public.mcp_oauth_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = pg_temp.h('R10');
  PERFORM pg_temp.chk('a refresh token older than 30 days gets nothing', pg_temp.renew('R10', 'A0', 'R0', NULL, 'c2'), 'invalid_grant');

  -- ==================== Settings > AI Tools ====================
  v := pg_temp.connect('0a', 'f1', '{read,schedule}', 'A11', 'R11');
  PERFORM pg_temp.expect('people list their connected apps', '0a', 'Chat App:read,schedule',
    'SELECT string_agg(app_name || '':'' || array_to_string(scopes, '',''), '';'') FROM public.list_mcp_oauth_grants(''#f1'') WHERE app_name = ''Chat App''');
  PERFORM pg_temp.expect('... only their own', '0d', 'Chat App', 'SELECT string_agg(app_name, '','') FROM public.list_mcp_oauth_grants(''#f1'')');
  PERFORM pg_temp.expect('... only of that workspace', '0a', NULL, 'SELECT string_agg(app_name, '','') FROM public.list_mcp_oauth_grants(''#f2'')');
  SELECT g.id::text INTO v2 FROM public.mcp_oauth_grants g WHERE g.user_id = pg_temp.id('0a') AND g.client_id = pg_temp.id('c1') AND g.revoked_at IS NULL;
  PERFORM pg_temp.expect('nobody disconnects another person''s app', '0c', 'Not allowed', format('SELECT ''ok'' FROM (SELECT public.revoke_mcp_oauth_grant(%L)) x', v2));
  PERFORM pg_temp.chk('... it still works', pg_temp.call('A11', 'list_accounts', '{}', '{result,total}'), '2');
  PERFORM pg_temp.expect('the person disconnects the app', '0a', 'ok', format('SELECT ''ok'' FROM (SELECT public.revoke_mcp_oauth_grant(%L)) x', v2));
  PERFORM pg_temp.chk('a disconnected app stops at once', pg_temp.call('A11', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.chk('... and cannot refresh', pg_temp.renew('R11', 'A0', 'R0'), 'invalid_grant');
  PERFORM pg_temp.expect('... and is gone from the list', '0a', NULL, 'SELECT string_agg(app_name, '','') FROM public.list_mcp_oauth_grants(''#f1'') WHERE app_name = ''Chat App''');

  -- ==================== The app ends its own token ====================
  PERFORM public.mcp_oauth_revoke_token(pg_temp.h('R-d'), pg_temp.id('c2'));
  PERFORM pg_temp.chk('another app cannot end a token', pg_temp.call('A-d', 'list_accounts', '{}', '{result,total}'), '0');
  PERFORM pg_temp.server('the server ends a refresh token for its app', 'ok', format('SELECT ''ok'' FROM (SELECT public.mcp_oauth_revoke_token(%L, ''#c1'')) x', pg_temp.h('R-d')));
  PERFORM pg_temp.chk('... which ends the connection', pg_temp.call('A-d', 'list_accounts', '{}', '{code}'), 'auth');

  -- ==================== Leaving the team ====================
  UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = pg_temp.id('0c');
  PERFORM pg_temp.chk('a suspended member''s app stops', pg_temp.call('A-c', 'list_accounts', '{}', '{code}'), 'auth');
  PERFORM pg_temp.chk('... and cannot refresh', pg_temp.renew('R-c', 'A0', 'R0'), 'invalid_grant');
  PERFORM pg_temp.chk('... and cannot connect again', pg_temp.code('0c', 'f1', '{read}'), 'Not allowed');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 90)) ORDER BY ok, n) FROM t_results);
END $$;
