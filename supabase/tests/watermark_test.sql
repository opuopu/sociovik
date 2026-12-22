-- Tests for 20261223250000_watermark.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;

-- 0a owner, 0b admin, 0c manager, 0d client, 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'w' || x || '@brand.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0d','0f']) x;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Mark WS', pg_temp.u('0a'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'manager', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{}');

DO $$
DECLARE ws uuid := pg_temp.u('f1'); r text; n int; v_pos text; v_size int;
BEGIN
  PERFORM pg_temp.as_user('0b');
  PERFORM public.set_watermark_settings(ws, 'text', ' Acme ', NULL, 'top-left', 30, 60, true);
  SELECT g.mark_position, g.size_pct INTO v_pos, v_size FROM public.get_watermark_settings(ws) g;
  RESET ROLE;
  PERFORM pg_temp.check_('admin saves and reads', v_pos = 'top-left' AND v_size = 30, coalesce(v_pos, 'null'));
  PERFORM pg_temp.check_('text is trimmed', (SELECT text_value = 'Acme' FROM public.watermark_settings WHERE workspace_id = ws));

  PERFORM pg_temp.as_user('0a');
  PERFORM public.set_watermark_settings(ws, 'image', '', 'https://cdn.example/logo.png', 'center', 25, 80, false);
  RESET ROLE;
  SELECT count(*) INTO n FROM public.watermark_settings WHERE workspace_id = ws;
  PERFORM pg_temp.check_('one row per workspace', n = 1, n::text);
  PERFORM pg_temp.check_('image mode stored', (SELECT mode = 'image' AND image_url = 'https://cdn.example/logo.png' AND mark_position = 'center' FROM public.watermark_settings WHERE workspace_id = ws));

  PERFORM pg_temp.as_user('0c');
  SELECT count(*) INTO n FROM public.get_watermark_settings(ws);
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', 'x', NULL, 'center', 20, 50, false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('manager can read', n = 1, n::text);
  PERFORM pg_temp.check_('manager cannot change', r = 'denied', r);

  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM public.get_watermark_settings(ws); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('client cannot read', r = 'denied', r);
  PERFORM pg_temp.as_user('0d');
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', 'x', NULL, 'center', 20, 50, false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('client cannot change', r = 'denied', r);

  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM public.get_watermark_settings(ws); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('outsider cannot read', r = 'denied', r);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', 'x', NULL, 'center', 20, 50, false); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('outsider cannot change', r = 'denied', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM 1 FROM public.watermark_settings; r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('no direct table read', r = 'denied', r);

  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', 'x', NULL, 'nowhere', 20, 50, false); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('bad position refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', 'x', NULL, 'center', 99, 50, false); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('size over 60 refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', 'x', NULL, 'center', 20, 0, false); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('opacity 0 refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_watermark_settings(ws, 'text', repeat('a', 61), NULL, 'center', 20, 50, false); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('long text refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_watermark_settings(ws, 'image', '', 'javascript:alert(1)', 'center', 20, 50, false); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('non-https image refused', r = 'check', r);
  PERFORM pg_temp.as_user('0b');
  BEGIN PERFORM public.set_watermark_settings(ws, 'video', 'x', NULL, 'center', 20, 50, false); r := 'allowed'; EXCEPTION WHEN check_violation THEN r := 'check'; END;
  RESET ROLE; PERFORM pg_temp.check_('bad mode refused', r = 'check', r);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
