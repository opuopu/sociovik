-- Attack tests for 20261215180000_security_lockdown.sql.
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
  tok text;
BEGIN
  PERFORM pg_temp.attempt('cannot make self admin', a, 'denied', format('UPDATE users_profile SET is_admin=true WHERE id=%L', a));
  PERFORM pg_temp.attempt('cannot set own plan', a, 'denied', format('UPDATE users_profile SET plan=''ultimate'' WHERE id=%L', a));
  PERFORM pg_temp.attempt('cannot set own credits', a, 'denied', format('UPDATE users_profile SET token_bank=999999 WHERE id=%L', a));
  PERFORM pg_temp.attempt('can edit own name', a, 'allowed', format('UPDATE users_profile SET full_name=''A'' WHERE id=%L', a));
  PERFORM pg_temp.attempt('cannot call admin_set_user_admin', a, 'denied', format('SELECT admin_set_user_admin(%L,true)', c));
  PERFORM pg_temp.attempt('cannot insert subscription', a, 'denied', format('INSERT INTO subscriptions(user_id,plan,status) VALUES (%L,''ultimate'',''active'')', a));
  PERFORM pg_temp.attempt('cannot allocate tokens', a, 'denied', format('SELECT allocate_tokens_on_payment(%L,''ultimate'')', a));
  PERFORM pg_temp.attempt('anon cannot allocate tokens', '', 'denied', format('SELECT allocate_tokens_on_payment(%L,''ultimate'')', a));
  PERFORM pg_temp.attempt('cannot refund tokens', a, 'denied', format('SELECT refund_tokens(%L,5000)', a));
  PERFORM pg_temp.attempt('cannot reset another user', a, 'denied', format('SELECT check_and_reset_tokens(%L)', o));
  PERFORM pg_temp.attempt('cannot call internal reset', a, 'denied', format('SELECT check_and_reset_tokens_internal(%L)', a));
  PERFORM pg_temp.attempt('can run own reset check', a, 'allowed', format('SELECT check_and_reset_tokens(%L)', a));
  PERFORM pg_temp.attempt('cannot join workspace directly', a, 'denied', format('INSERT INTO workspace_members(workspace_id,user_id,role,status) VALUES (%L,%L,''admin'',''active'')', w, a));
  PERFORM pg_temp.attempt('member cannot promote self', c, 'denied', format('UPDATE workspace_members SET role=''admin'' WHERE user_id=%L', c));
  PERFORM pg_temp.attempt('member cannot remove owner', c, 'denied', format('DELETE FROM workspace_members WHERE user_id=%L', o));
  PERFORM pg_temp.attempt('owner can change member role', o, 'allowed', format('UPDATE workspace_members SET role=''manager'' WHERE user_id=%L AND workspace_id=%L', c, w));
  PERFORM pg_temp.attempt('owner can change it back', o, 'allowed', format('UPDATE workspace_members SET role=''content_creator'' WHERE user_id=%L AND workspace_id=%L', c, w));
  PERFORM pg_temp.attempt('creator cannot edit workspace', c, 'denied', format('UPDATE workspaces SET name=''x'' WHERE id=%L', w));
  PERFORM pg_temp.attempt('owner can edit workspace', o, 'allowed', format('UPDATE workspaces SET name=''y'' WHERE id=%L', w));
  PERFORM pg_temp.attempt('owner cannot set workspace plan', o, 'denied', format('UPDATE workspaces SET plan=''ultimate'' WHERE id=%L', w));
  PERFORM pg_temp.attempt('user can create workspace', a, 'allowed', format('INSERT INTO workspaces(id,name,owner_id,slug,timezone) VALUES (''00000000-0000-4000-8000-0000000000f2'',''A ws'',%L,''a-ws'',''UTC'')', a));
  PERFORM pg_temp.attempt('new owner can add self as admin', a, 'allowed', format('INSERT INTO workspace_members(workspace_id,user_id,role,status) VALUES (''00000000-0000-4000-8000-0000000000f2'',%L,''admin'',''active'')', a));
  PERFORM pg_temp.attempt('creator cannot invite', c, 'denied', format('SELECT create_workspace_invitation(%L,''z@sec.example'',''admin'')', w));
  PERFORM pg_temp.attempt('creator cannot approve', c, 'denied', format('UPDATE collab_approvals SET status=''approved'' WHERE id=%L', e));
  PERFORM pg_temp.attempt('anon cannot list approvals', '', 'denied', 'SELECT * FROM collab_approvals');
  PERFORM pg_temp.attempt('anon wrong token refused', '', 'denied', 'SELECT respond_shared_approval(''wrong-token-1234567890'',''approved'')');
  PERFORM pg_temp.attempt('anon right token works once', '', 'allowed', 'SELECT respond_shared_approval(''sec-test-token-1234567890'',''approved'')');
  PERFORM pg_temp.attempt('anon cannot answer twice', '', 'denied', 'SELECT respond_shared_approval(''sec-test-token-1234567890'',''rejected'')');
  PERFORM pg_temp.attempt('cannot read provider secrets', a, 'denied', 'SELECT * FROM ai_provider_secrets');
  PERFORM pg_temp.attempt('cannot set provider key', a, 'denied', 'SELECT admin_set_provider_key(gen_random_uuid(),''k'')');
  INSERT INTO t_results SELECT 'no plain provider keys left', NOT EXISTS (SELECT 1 FROM public.ai_providers WHERE api_key IS NOT NULL), '';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  tok := public.create_workspace_invitation(w::uuid, 'Attacker@sec.example', 'client')->>'token';
  PERFORM pg_temp.attempt('invite refused for wrong email', c, 'denied', format('SELECT accept_workspace_invitation(%L)', tok));
  PERFORM pg_temp.attempt('invitee can accept', a, 'allowed', format('SELECT accept_workspace_invitation(%L)', tok));
  PERFORM pg_temp.attempt('invite cannot be reused', a, 'denied', format('SELECT accept_workspace_invitation(%L)', tok));
  INSERT INTO t_results SELECT 'invitee got the invited role only',
    (SELECT role FROM public.workspace_members WHERE user_id = a::uuid AND workspace_id = w::uuid) IS NOT DISTINCT FROM 'client', '';

  UPDATE public.users_profile SET token_bank = 100, tokens_used_this_month = NULL WHERE id = a::uuid;
  INSERT INTO t_results SELECT 'deduct works', (public.deduct_tokens_atomic(a::uuid, 30)->>'token_bank')::int IS NOT DISTINCT FROM 70, '';
  INSERT INTO t_results SELECT 'overspend refused', (public.deduct_tokens_atomic(a::uuid, 71)->>'success') IS NOT DISTINCT FROM 'false', '';
  INSERT INTO t_results SELECT 'refund works', (public.refund_tokens(a::uuid, 30)->>'token_bank')::int IS NOT DISTINCT FROM 100, '';

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
