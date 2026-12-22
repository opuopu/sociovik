-- Tests for 20261223200500_white_label.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;

-- 0a owner, 0b admin, 0c manager, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'a' || x || '@brand.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Brand WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'manager', 'active', '{}');

DO $$
DECLARE ws uuid := pg_temp.u('f1'); n bigint; r text; can_admin boolean; can_mgr boolean;
BEGIN
  PERFORM pg_temp.as_user('0b');
  INSERT INTO workspace_branding (workspace_id, brand_name, primary_color, custom_domain, gtm_id)
  VALUES (ws, 'Acme', '#112233', 'app.acme.com', 'GTM-ABC123');
  can_admin := public.can_manage_branding_object(ws::text || '/logo.png');
  RESET ROLE;
  PERFORM pg_temp.check_('admin saves branding', (SELECT brand_name = 'Acme' FROM workspace_branding WHERE workspace_id = ws));
  PERFORM pg_temp.check_('new domain is pending', (SELECT domain_status = 'pending_verification' FROM workspace_branding WHERE workspace_id = ws));

  PERFORM pg_temp.as_user('0b');
  BEGIN UPDATE workspace_branding SET domain_status = 'verified' WHERE workspace_id = ws; r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('user cannot set domain status', r = 'denied', r);

  PERFORM pg_temp.as_user('0b');
  UPDATE workspace_branding SET brand_name = 'Acme 2' WHERE workspace_id = ws;
  RESET ROLE;
  PERFORM pg_temp.check_('status kept when domain unchanged', (SELECT domain_status = 'pending_verification' AND brand_name = 'Acme 2' FROM workspace_branding WHERE workspace_id = ws));

  PERFORM pg_temp.as_user('0b');
  UPDATE workspace_branding SET custom_domain = NULL WHERE workspace_id = ws;
  RESET ROLE;
  PERFORM pg_temp.check_('removing the domain clears the status', (SELECT domain_status = 'none' FROM workspace_branding WHERE workspace_id = ws));

  PERFORM pg_temp.as_user('0c');
  SELECT count(*) INTO n FROM workspace_branding WHERE workspace_id = ws;
  UPDATE workspace_branding SET brand_name = 'Hacked' WHERE workspace_id = ws;
  can_mgr := public.can_manage_branding_object(ws::text || '/logo.png');
  RESET ROLE;
  PERFORM pg_temp.check_('manager can read branding', n = 1, n::text);
  PERFORM pg_temp.check_('manager cannot change branding', (SELECT brand_name = 'Acme 2' FROM workspace_branding WHERE workspace_id = ws));

  PERFORM pg_temp.as_user('0f');
  SELECT count(*) INTO n FROM workspace_branding;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider reads nothing', n = 0, n::text);

  PERFORM pg_temp.as_user('0f');
  BEGIN INSERT INTO workspace_branding (workspace_id, brand_name) VALUES (ws, 'x'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot insert', r = 'denied', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN UPDATE workspace_branding SET primary_color = 'red' WHERE workspace_id = ws; r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('bad colour refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN UPDATE workspace_branding SET gtm_id = 'UA-1"><script>' WHERE workspace_id = ws; r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('bad GTM id refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN UPDATE workspace_branding SET logo_url = 'javascript:alert(1)' WHERE workspace_id = ws; r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('non-https logo refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN UPDATE workspace_branding SET custom_domain = 'not a domain' WHERE workspace_id = ws; r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('bad domain refused', r = 'check', r);

  PERFORM pg_temp.check_('admin may use own workspace folder', can_admin, 'false');
  PERFORM pg_temp.check_('manager may not upload', NOT can_mgr, 'true');
  PERFORM pg_temp.check_('odd folder name refused', NOT public.can_manage_branding_object('not-a-uuid/logo.png'));
  PERFORM pg_temp.check_('bucket limits', (SELECT file_size_limit = 3145728 AND NOT ('image/svg+xml' = ANY (allowed_mime_types)) FROM storage.buckets WHERE id = 'branding'));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
