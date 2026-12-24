-- Tests for 20261224110000_tumblr.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;

INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
VALUES (pg_temp.u('0a'), 'a0a@tumblr.example', now(), 'authenticated', 'authenticated');

DO $$
DECLARE r text; n bigint;
BEGIN
  -- No list of social networks is left without Tumblr.
  SELECT count(*) INTO n FROM pg_constraint con
  WHERE con.contype = 'c' AND con.connamespace = 'public'::regnamespace AND con.conname LIKE '%platform\_check'
    AND pg_get_constraintdef(con.oid) LIKE '%''instagram''%' AND pg_get_constraintdef(con.oid) LIKE '%ARRAY[%'
    AND pg_get_constraintdef(con.oid) NOT LIKE '%''tumblr''%';
  PERFORM pg_temp.check_('every platform list has tumblr', n = 0, n::text);

  BEGIN
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, is_active, connection_status)
    VALUES (pg_temp.u('e1'), pg_temp.u('0a'), NULL, 'tumblr', 'myblog', 't:abc123', true, 'connected');
    r := 'saved';
  EXCEPTION WHEN check_violation THEN r := 'check';
  END;
  PERFORM pg_temp.check_('a tumblr account can be saved', r = 'saved', r);

  BEGIN
    INSERT INTO public.publishing_posts (user_id, social_account_id, platform, content, status)
    VALUES (pg_temp.u('0a'), pg_temp.u('e1'), 'tumblr', 'Hello Tumblr', 'draft');
    r := 'saved';
  EXCEPTION WHEN check_violation THEN r := 'check';
  END;
  PERFORM pg_temp.check_('a tumblr post can be saved', r = 'saved', r);

  -- The other networks are still accepted: the lists only grew.
  BEGIN
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, external_id, is_active, connection_status)
    VALUES (pg_temp.u('e2'), pg_temp.u('0a'), NULL, 'instagram', 'insta', 'ig1', true, 'connected');
    r := 'saved';
  EXCEPTION WHEN check_violation THEN r := 'check';
  END;
  PERFORM pg_temp.check_('other networks still saved', r = 'saved', r);

  -- Running the migration again changes nothing.
  SELECT count(*) INTO n FROM pg_constraint con
  WHERE con.contype = 'c' AND con.connamespace = 'public'::regnamespace AND con.conname LIKE '%platform\_check'
    AND pg_get_constraintdef(con.oid) ~ '''tumblr''.*''tumblr''';
  PERFORM pg_temp.check_('tumblr is listed once', n = 0, n::text);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
