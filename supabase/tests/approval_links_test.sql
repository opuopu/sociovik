-- Attack tests for 20261215205000_approval_links.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000000a', 'owner@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000b', 'attacker@sec.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000000c', 'creator@sec.example', now(), 'authenticated', 'authenticated');
INSERT INTO public.workspaces (id, name, owner_id) VALUES
 ('00000000-0000-4000-8000-0000000000f1', 'Sec WS', '00000000-0000-4000-8000-00000000000a');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'admin', 'active'),
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000c', 'content_creator', 'active');
INSERT INTO public.collab_approvals (id, workspace_id, entity_type, entity_id, requested_by, status, share_token) VALUES
 ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'post', 'x',
  '00000000-0000-4000-8000-00000000000c', 'pending', 'sec-test-token-1234567890');

-- Runs SQL as a user. "denied" means an error or zero affected rows.
CREATE FUNCTION pg_temp.attempt(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint := 0; r text := 'allowed'; d text := '';
BEGIN
  PERFORM set_config('request.jwt.claims', CASE WHEN p_uid = '' THEN '{"role":"anon"}'
    ELSE json_build_object('sub', p_uid, 'role', 'authenticated')::text END, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END);
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN r := 'denied'; d := 'no rows'; END IF;
  EXCEPTION WHEN OTHERS THEN r := 'denied'; d := SQLERRM; END;
  RESET ROLE;
  INSERT INTO t_results VALUES (p_name, r = p_expect, d);
END $$;

DO $$
DECLARE
  o text := '00000000-0000-4000-8000-00000000000a';
  a text := '00000000-0000-4000-8000-00000000000b';
  c text := '00000000-0000-4000-8000-00000000000c';
  w text := '00000000-0000-4000-8000-0000000000f1';
  e text := '00000000-0000-4000-8000-0000000000e1';
  ins text := 'INSERT INTO collab_approvals(workspace_id,entity_type,entity_id,entity_title,status) VALUES (%L,''post'',%L,''T'',%L)';
BEGIN
  PERFORM pg_temp.attempt('creator can list requests', c, 'allowed', 'SELECT id, status FROM collab_approvals');
  PERFORM pg_temp.attempt('creator cannot read token', c, 'denied', 'SELECT share_token FROM collab_approvals');
  PERFORM pg_temp.attempt('creator cannot fetch link', c, 'denied', format('SELECT get_approval_link_token(%L)', e));
  PERFORM pg_temp.attempt('creator cannot set token', c, 'denied', format('UPDATE collab_approvals SET share_token=''mine-1234567890123'' WHERE id=%L', e));
  PERFORM pg_temp.attempt('creator cannot insert token', c, 'denied', format('INSERT INTO collab_approvals(workspace_id,entity_id,share_token) VALUES (%L,''y'',''mine-1234567890123'')', w));
  PERFORM pg_temp.attempt('creator can request', c, 'allowed', format(ins, w, 'new', 'pending'));
  PERFORM pg_temp.attempt('creator cannot insert approved', c, 'denied', format(ins, w, 'new2', 'approved'));
  PERFORM pg_temp.attempt('creator cannot pose as someone else', c, 'denied', format('INSERT INTO collab_approvals(workspace_id,entity_id,requested_by) VALUES (%L,''z'',%L)', w, o));
  INSERT INTO t_results SELECT 'token is made by the database and requester is the caller',
    EXISTS (SELECT 1 FROM public.collab_approvals WHERE entity_id = 'new' AND share_token ~ '^[0-9a-f]{64}$' AND requested_by = c::uuid), '';
  PERFORM pg_temp.attempt('owner can fetch link', o, 'allowed', format('SELECT get_approval_link_token(%L)', e));
  PERFORM pg_temp.attempt('outsider cannot fetch link', a, 'denied', format('SELECT get_approval_link_token(%L)', e));
  PERFORM pg_temp.attempt('anon cannot fetch link', '', 'denied', format('SELECT get_approval_link_token(%L)', e));
  PERFORM pg_temp.attempt('outsider cannot update directly', a, 'denied', format('UPDATE collab_approvals SET status=''approved'' WHERE id=%L', e));
  PERFORM pg_temp.attempt('creator cannot answer through the link', c, 'denied', 'SELECT respond_shared_approval(''sec-test-token-1234567890'',''approved'')');
  PERFORM pg_temp.attempt('signed-in client from outside can answer', a, 'allowed', 'SELECT respond_shared_approval(''sec-test-token-1234567890'',''approved'')');
  UPDATE public.collab_approvals SET status = 'pending' WHERE id = e::uuid;
  PERFORM pg_temp.attempt('owner can approve directly', o, 'allowed', format('UPDATE collab_approvals SET status=''approved'' WHERE id=%L', e));
  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
