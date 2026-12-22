-- Tests for 20261223220000_short_links.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner/admin, 0b content creator, 0d client, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'k' || x || '@links.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0d','0f']) x;
INSERT INTO public.users_profile (id, email, full_name) SELECT pg_temp.u(x), 'k' || x || '@links.example', 'User ' || x FROM unnest(ARRAY['0a','0b','0d','0f']) x
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.workspaces (id, name, owner_id, timezone) VALUES (pg_temp.u('f1'), 'Links WS', pg_temp.u('0a'), 'UTC');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{}');

DO $$
DECLARE c1 text; c2 text; c3 text; n int; r text; t text; clk bigint; lid uuid; i int; good boolean := true; s record;
BEGIN
  -- codes
  FOR i IN 1..200 LOOP IF public.new_short_code() !~ '^[0-9A-Za-z]{7}$' THEN good := false; END IF; END LOOP;
  PERFORM pg_temp.check_('codes are 7 letters and digits', good);

  PERFORM pg_temp.as_user('0b');
  c1 := create_short_link(pg_temp.u('f1'), 'https://example.com/a?utm_source=x&b=1');
  c2 := create_short_link(pg_temp.u('f1'), 'https://example.com/a?utm_source=x&b=1');
  RESET ROLE;
  PERFORM pg_temp.check_('member creates a link', c1 ~ '^[0-9A-Za-z]{7}$', c1);
  PERFORM pg_temp.check_('two links for one address get two codes', c1 <> c2);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM create_short_link(pg_temp.u('f1'), 'javascript:alert(1)'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('javascript address refused', r LIKE 'Only http%', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM create_short_link(pg_temp.u('f1'), 'ftp://example.com/x'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('ftp address refused', r LIKE 'Only http%', r);

  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM create_short_link(pg_temp.u('f1'), 'https://example.com/c'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('client cannot create', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM list_short_links(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot list', r = 'Not allowed', r);

  -- redirect
  SET LOCAL ROLE anon;
  t := resolve_short_link(c1, 'News.Example.com', 'bd');
  RESET ROLE;
  PERFORM pg_temp.check_('anon resolves a code', t = 'https://example.com/a?utm_source=x&b=1', t);
  SET LOCAL ROLE anon;
  PERFORM resolve_short_link(c1, NULL, NULL);
  PERFORM resolve_short_link(c1, 'x', 'bad-country');
  r := coalesce(resolve_short_link('zzzzzzz'), 'null');
  RESET ROLE;
  PERFORM pg_temp.check_('unknown code gives nothing', r = 'null', r);
  SELECT clicks, id INTO clk, lid FROM public.short_links WHERE code = c1;
  PERFORM pg_temp.check_('clicks are counted', clk = 3, clk::text);
  SELECT count(*) INTO n FROM public.short_link_clicks WHERE link_id = lid AND referrer_host = 'news.example.com' AND country = 'BD';
  PERFORM pg_temp.check_('click log keeps host and country', n = 1, n::text);
  SELECT count(*) INTO n FROM public.short_link_clicks WHERE link_id = lid AND country IS NULL;
  PERFORM pg_temp.check_('bad country is dropped', n = 2, n::text);
  SET LOCAL ROLE anon;
  r := coalesce(resolve_short_link('abc'), 'null');
  RESET ROLE;
  PERFORM pg_temp.check_('badly formed code gives nothing', r = 'null', r);

  -- no direct table access
  SET LOCAL ROLE anon;
  BEGIN PERFORM 1 FROM public.short_links LIMIT 1; r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('anon cannot read the table', r LIKE 'permission denied%', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM 1 FROM public.short_link_clicks LIMIT 1; r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member cannot read the click log directly', r LIKE 'permission denied%', r);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.create_short_link_internal(pg_temp.u('f1'), 'https://example.com/z', NULL, NULL); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('internal creator is service role only', r LIKE 'permission denied%', r);

  -- list and search
  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_short_links(pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('list shows both links', n = 2, n::text);
  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_short_links(pg_temp.u('f1'), '100%');
  RESET ROLE;
  PERFORM pg_temp.check_('search treats % as plain text', n = 0, n::text);
  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_short_links(pg_temp.u('f1'), 'EXAMPLE.com/a');
  RESET ROLE;
  PERFORM pg_temp.check_('search finds by address', n = 2, n::text);

  -- delete: creator and admin yes, other member no
  PERFORM pg_temp.as_user('0a');
  c3 := create_short_link(pg_temp.u('f1'), 'https://example.com/admin');
  RESET ROLE;
  SELECT id INTO lid FROM public.short_links WHERE code = c3;
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM delete_short_link(lid); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('member cannot delete a link of someone else', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0a');
  PERFORM delete_short_link(lid);
  RESET ROLE;
  SELECT count(*) INTO n FROM public.short_links WHERE id = lid;
  PERFORM pg_temp.check_('creator deletes', n = 0, n::text);
  SELECT id INTO lid FROM public.short_links WHERE code = c1;
  PERFORM pg_temp.as_user('0a');
  PERFORM delete_short_link(lid);
  RESET ROLE;
  SELECT count(*) INTO n FROM public.short_link_clicks WHERE link_id = lid;
  PERFORM pg_temp.check_('admin deletes a link of a member, log goes too', n = 0, n::text);
  SET LOCAL ROLE anon;
  r := coalesce(resolve_short_link(c1), 'null');
  RESET ROLE;
  PERFORM pg_temp.check_('deleted code gives nothing', r = 'null', r);

  -- settings
  PERFORM pg_temp.as_user('0b');
  SELECT * INTO s FROM get_short_link_settings(pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('settings default to off', s.auto_shorten = false AND s.excluded_platforms = '{}', s::text);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM set_short_link_settings(pg_temp.u('f1'), true, ARRAY['x']); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('content creator cannot change settings', r = 'Not allowed', r);
  PERFORM pg_temp.as_user('0a');
  PERFORM set_short_link_settings(pg_temp.u('f1'), true, ARRAY['Twitter', 'twitter', 'bad name!', 'telegram']);
  SELECT * INTO s FROM get_short_link_settings(pg_temp.u('f1'));
  RESET ROLE;
  PERFORM pg_temp.check_('admin saves settings, names cleaned', s.auto_shorten AND s.excluded_platforms = ARRAY['telegram', 'twitter'], s::text);

  -- publisher path (service role)
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  SET LOCAL ROLE service_role;
  c1 := create_short_link_internal(pg_temp.u('f1'), 'https://example.com/p', NULL, NULL);
  RESET ROLE;
  PERFORM pg_temp.check_('service role can create without a user', c1 ~ '^[0-9A-Za-z]{7}$', c1);

  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM get_short_link_settings(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  RESET ROLE;
  PERFORM pg_temp.check_('client cannot read settings', r = 'Not allowed', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
