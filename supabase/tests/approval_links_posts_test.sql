-- Attack tests for 20261224130000_approval_links_posts.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
-- In the SQL texts #d1 stands for 00000000-0000-4000-8000-0000000000d1, and @b1 for the present approval_requested_at of post b1.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);

CREATE FUNCTION pg_temp.ids(p_sql text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_sql, '#([0-9a-f]{2})', '00000000-0000-4000-8000-0000000000\1', 'g') $$;
-- Runs a query as a user ('' = anon, 'server' = service role) and gives its single value, or its error text.
CREATE FUNCTION pg_temp.q(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; x text;
BEGIN
  FOR x IN SELECT DISTINCT m[1] FROM regexp_matches(p_sql, '@([be][0-9a-f])\M', 'g') m LOOP
    p_sql := replace(p_sql, '@' || x, quote_nullable((SELECT approval_requested_at FROM public.publishing_posts WHERE id = pg_temp.ids('#' || x)::uuid)));
  END LOOP;
  PERFORM set_config('request.jwt.claims', CASE p_uid WHEN '' THEN '{"role":"anon"}' WHEN 'server' THEN '{"role":"service_role"}'
    ELSE json_build_object('sub', pg_temp.ids('#' || p_uid), 'role', 'authenticated')::text END, true);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', CASE p_uid WHEN '' THEN 'anon' WHEN 'server' THEN 'service_role' ELSE 'authenticated' END);
    EXECUTE pg_temp.ids(p_sql) INTO r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'permission denied%' THEN 'no privilege' WHEN SQLERRM LIKE '%row-level security%' THEN 'rls' ELSE SQLERRM END;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN r;
END $$;
CREATE FUNCTION pg_temp.expect(p_name text, p_uid text, p_expect text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text := pg_temp.q(p_uid, p_sql);
BEGIN
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, r IS NOT DISTINCT FROM p_expect,
    CASE WHEN r IS DISTINCT FROM p_expect THEN 'got ' || coalesce(r, 'null') ELSE '' END);
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;
-- A draft as the composer makes it. The caption names the post, so a leak can be seen.
CREATE FUNCTION pg_temp.ins(p_id text, p_user text, p_ws text, p_acc text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO publishing_posts (id, user_id, workspace_id, social_account_id, platform, content, media_urls, status, scheduled_at)
    VALUES (''#%s'', ''#%s'', ''#%s'', ''#%s'', ''facebook'', ''cap-%1$s'', ''{https://cdn.example/%1$s.jpg}'', ''draft'', now() + interval ''1 day'') RETURNING status',
    p_id, p_user, p_ws, p_acc) $$;
-- Answer through a link.
CREATE FUNCTION pg_temp.ans(p_token text, p_post text, p_decision text, p_note text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT coalesce(r ->> ''error'', r ->> ''post_status'') FROM respond_approval_link(%L, ''#%s'', %L, %L, @%2$s) r', p_token, p_post, p_decision, p_note) $$;
CREATE FUNCTION pg_temp.post_state(p_post text) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ', status, approval_status, right(reviewed_by::text, 2)) FROM public.publishing_posts WHERE id = pg_temp.ids('#' || p_post)::uuid $$;

-- f1: 0a owner, 0b manager, 0c author (posts need approval). f2: 0f owner, 1c author. 0e belongs nowhere.
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.ids('#' || x)::uuid, 'u' || x || '@link.example', now(), 'authenticated', 'authenticated'
FROM unnest(ARRAY['0a', '0b', '0c', '1c', '0e', '0f']) x;
DO $$
BEGIN
  EXECUTE pg_temp.ids($q$
    INSERT INTO public.workspaces (id, name, owner_id) VALUES ('#f1', 'Link WS', '#0a'), ('#f2', 'Other WS', '#0f');
    INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
      ('#f1', '#0a', 'admin', 'active', '{}'), ('#f1', '#0b', 'manager', 'active', '{}'), ('#f1', '#0c', 'content_creator', 'active', '{}'),
      ('#f2', '#0f', 'admin', 'active', '{}'), ('#f2', '#1c', 'content_creator', 'active', '{}');
    INSERT INTO public.social_accounts (id, user_id, workspace_id, platform, account_username, account_display_name, external_id,
        access_token, access_token_encrypted, refresh_token, extra_data, is_active, connection_status) VALUES
      ('#d1', '#0a', '#f1', 'facebook', 'd1', 'Alpha', 'x1', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected'),
      ('#d6', '#0f', '#f2', 'facebook', 'd6', 'Foxtrot', 'x6', 'SECRETVALUE', 'SECRETVALUE', 'SECRETVALUE', '{}', true, 'connected');
    INSERT INTO public.member_account_access (workspace_id, user_id, account_id) VALUES
      ('#f1', '#0b', '#d1'), ('#f1', '#0c', '#d1'), ('#f2', '#1c', '#d6');
    INSERT INTO public.collab_approvals (id, workspace_id, entity_type, entity_id, entity_title, requested_by, status, share_token) VALUES
      ('#e9', '#f1', 'post', 'x', 'Old typed entry', '#0c', 'pending', 'legacy-token-1234567890-abcdefghijklmnop');
  $q$);
END $$;

DO $$
DECLARE
  x text; j jsonb; tok text; tok2 text; tok3 text; tok4 text; tok5 text; l1 uuid; l4 uuid; i int;
  bad text := 'This link is not valid or has expired';
  not_part text := 'This post is not part of this link';
  mk text := 'SELECT create_post_approval_link(''#%s'', ''{%s}'', %L, %L, NULL, %s)::text';
BEGIN
  -- ==================== Posts that wait for approval ====================
  FOREACH x IN ARRAY ARRAY['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b8'] LOOP
    PERFORM pg_temp.q('0c', pg_temp.ins(x, '0c', 'f1', 'd1'));
  END LOOP;
  PERFORM pg_temp.q('1c', pg_temp.ins('e1', '1c', 'f2', 'd6'));
  PERFORM pg_temp.expect('seed: six posts wait in f1', '0c', '6', 'SELECT submit_posts_for_approval(''{#b1,#b2,#b3,#b4,#b6,#b8}'')'); -- b5 stays a plain draft
  PERFORM pg_temp.expect('seed: one post waits in f2', '1c', '1', 'SELECT submit_posts_for_approval(''{#e1}'')');

  -- ==================== Who may make a link, and for which posts ====================
  PERFORM pg_temp.expect('anon cannot make a link', '', 'no privilege', format(mk, 'f1', '#b1', 'T', 'N', 14));
  PERFORM pg_temp.expect('author cannot make a link', '0c', 'Only an admin or manager can make a client link', format(mk, 'f1', '#b1', 'T', 'N', 14));
  PERFORM pg_temp.expect('outsider cannot make a link', '0f', 'Only an admin or manager can make a client link', format(mk, 'f1', '#b1', 'T', 'N', 14));
  PERFORM pg_temp.expect('no posts is refused', '0a', 'Choose 1 to 50 posts', format(mk, 'f1', '', 'T', 'N', 14));
  PERFORM pg_temp.expect('a post that does not wait is refused', '0a', 'Some of these posts are not waiting for approval, or you cannot review them', format(mk, 'f1', '#b1,#b5', 'T', 'N', 14));
  PERFORM pg_temp.expect('a post of another workspace is refused', '0a', 'Some of these posts are not waiting for approval, or you cannot review them', format(mk, 'f1', '#b1,#e1', 'T', 'N', 14));
  PERFORM pg_temp.expect('own workspace, foreign post is refused', '0f', 'Some of these posts are not waiting for approval, or you cannot review them', format(mk, 'f2', '#b1', 'T', 'N', 14));
  PERFORM pg_temp.expect('unknown post is refused', '0a', 'Some of these posts are not waiting for approval, or you cannot review them', format(mk, 'f1', '#77', 'T', 'N', 14));

  j := pg_temp.q('0a', format(mk, 'f1', '#b1,#b2,#b3,#b1', 'June posts', 'Please read', 14))::jsonb;
  tok := j ->> 'token'; l1 := (j ->> 'id')::uuid;
  PERFORM pg_temp.check_('owner makes a link', tok ~ '^[0-9a-f]{64}$', j::text);
  PERFORM pg_temp.check_('the link holds its three posts once', (SELECT count(*) = 3 FROM public.approval_link_posts WHERE approval_id = l1));
  PERFORM pg_temp.check_('it ends in 14 days', (SELECT expires_at BETWEEN now() + interval '13 days' AND now() + interval '15 days' FROM public.collab_approvals WHERE id = l1));
  PERFORM pg_temp.check_('expiry is capped at 90 days', (pg_temp.q('0a', format(mk, 'f1', '#b8', 'T', 'N', 9999))::jsonb ->> 'expires_at')::timestamptz < now() + interval '91 days');

  -- ==================== The token at rest ====================
  PERFORM pg_temp.check_('only the hash is stored', (SELECT token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex') AND share_token IS NULL FROM public.collab_approvals WHERE id = l1));
  PERFORM pg_temp.check_('the token is in no column', NOT EXISTS (SELECT 1 FROM public.collab_approvals c WHERE to_jsonb(c)::text LIKE '%' || tok || '%'));
  PERFORM pg_temp.expect('a member cannot read the hash', '0a', 'no privilege', 'SELECT token_hash FROM collab_approvals LIMIT 1');
  PERFORM pg_temp.expect('a member cannot set the hash', '0a', 'no privilege', format('UPDATE collab_approvals SET token_hash = ''x'' WHERE id = %L RETURNING 1', l1));
  PERFORM pg_temp.expect('a member cannot move the expiry', '0a', 'no privilege', format('UPDATE collab_approvals SET expires_at = now() + interval ''9 years'' WHERE id = %L RETURNING 1', l1));
  PERFORM pg_temp.expect('the old copy-link call gives nothing', '0a', NULL, format('SELECT get_approval_link_token(%L)', l1));
  PERFORM pg_temp.expect('the hash is not a token', '', NULL, format('SELECT get_approval_link(%L)::text', (SELECT token_hash FROM public.collab_approvals WHERE id = l1)));
  PERFORM pg_temp.expect('the old answer call does not know the token', '', 'This link is not valid or was already answered', format('SELECT respond_shared_approval(%L, ''approved'')', tok));

  -- ==================== The table behind the link ====================
  PERFORM pg_temp.expect('anon cannot read link posts', '', 'no privilege', 'SELECT count(*) FROM approval_link_posts');
  PERFORM pg_temp.expect('approver reads link posts', '0a', '4', 'SELECT count(*) FROM approval_link_posts');
  PERFORM pg_temp.expect('author reads none', '0c', '0', 'SELECT count(*) FROM approval_link_posts');
  PERFORM pg_temp.expect('other workspace reads none', '0f', '0', 'SELECT count(*) FROM approval_link_posts');
  PERFORM pg_temp.expect('nobody adds a post to a link', '0a', 'no privilege', format('INSERT INTO approval_link_posts (approval_id, post_id, workspace_id) VALUES (%L, ''#b4'', ''#f1'') RETURNING 1', l1));
  PERFORM pg_temp.expect('nobody writes a decision', '0a', 'no privilege', 'UPDATE approval_link_posts SET decision = ''approved'' RETURNING 1');
  FOREACH x IN ARRAY ARRAY['review_post_as(''#0a'', ''#b1'', ''approved'', NULL, now())', 'approval_token_hash(''x'')',
      'approval_link_guard_caller(''read'')', 'approval_link_guard_link(''#e9'', ''read'')'] LOOP
    PERFORM pg_temp.expect('inner function closed to anon: ' || left(x, 24), '', 'no privilege', 'SELECT ' || x);
    PERFORM pg_temp.expect('inner function closed to users: ' || left(x, 24), '0c', 'no privilege', 'SELECT ' || x);
  END LOOP;

  -- ==================== Reading the link signed out ====================
  j := pg_temp.q('', format('SELECT get_approval_link(%L)::text', tok))::jsonb;
  PERFORM pg_temp.check_('anon reads the link', j ->> 'kind' = 'posts' AND j ->> 'title' = 'June posts' AND j ->> 'notes' = 'Please read' AND j ->> 'expired' = 'false', j::text);
  PERFORM pg_temp.check_('it shows exactly its posts', (SELECT string_agg(right(p ->> 'id', 2), ',' ORDER BY p ->> 'id') FROM jsonb_array_elements(j -> 'posts') p) = 'b1,b2,b3', j::text);
  PERFORM pg_temp.check_('with caption, media, network and time', (j #>> '{posts,0,content}') LIKE 'cap-b_' AND (j #>> '{posts,0,media_urls,0}') LIKE 'https://cdn.example/b_.jpg'
    AND j #>> '{posts,0,platform}' = 'Facebook' AND j #>> '{posts,0,account_name}' = 'Alpha' AND j #>> '{posts,0,scheduled_at}' IS NOT NULL AND j #>> '{posts,0,state}' = 'waiting', j::text);
  PERFORM pg_temp.check_('and nothing of other posts or secrets', j::text NOT LIKE '%cap-b4%' AND j::text NOT LIKE '%cap-e1%' AND j::text NOT LIKE '%SECRETVALUE%'
    AND j::text NOT LIKE '%token%' AND j::text NOT LIKE '%' || pg_temp.ids('#0c') || '%');
  PERFORM pg_temp.expect('wrong token reads nothing', '', NULL, format('SELECT get_approval_link(%L)::text', translate(tok, '0123456789abcdef', '123456789abcdef0')));
  PERFORM pg_temp.expect('short token reads nothing', '', NULL, 'SELECT get_approval_link(''abc'')::text');
  PERFORM pg_temp.expect('part of the token reads nothing', '', NULL, format('SELECT get_approval_link(%L)::text', left(tok, 40)));
  PERFORM pg_temp.expect('empty token reads nothing', '', NULL, 'SELECT get_approval_link(NULL)::text');

  -- ==================== Answers that must be refused ====================
  PERFORM pg_temp.expect('wrong token cannot answer', '', bad, pg_temp.ans(translate(tok, '0123456789abcdef', '123456789abcdef0'), 'b1', 'approved', NULL));
  PERFORM pg_temp.expect('old typed-text token cannot answer a post', '', bad, pg_temp.ans('legacy-token-1234567890-abcdefghijklmnop', 'b1', 'approved', NULL));
  PERFORM pg_temp.expect('a post outside the link', '', not_part, pg_temp.ans(tok, 'b4', 'approved', NULL));
  PERFORM pg_temp.expect('a post of another workspace', '', not_part, pg_temp.ans(tok, 'e1', 'approved', NULL));
  PERFORM pg_temp.expect('unknown decision', '', 'Choose approve, reject or request changes', pg_temp.ans(tok, 'b1', 'scheduled', NULL));
  PERFORM pg_temp.expect('reject needs a note', '', 'Add a note so the author knows what to change', pg_temp.ans(tok, 'b1', 'rejected', '  '));
  PERFORM pg_temp.expect('changes need a note', '', 'Add a note so the author knows what to change', pg_temp.ans(tok, 'b1', 'changes_requested', NULL));
  PERFORM pg_temp.expect('a version the reviewer did not read', '', 'This post was changed. Read it again.',
    format('SELECT respond_approval_link(%L, ''#b1'', ''approved'', NULL, now() - interval ''1 hour'') ->> ''error''', tok));
  PERFORM pg_temp.expect('no version given', '', 'This post was changed. Read it again.', format('SELECT respond_approval_link(%L, ''#b1'', ''approved'', NULL, NULL) ->> ''error''', tok));
  PERFORM pg_temp.expect('the author cannot approve own post through the link', '0c', 'Not allowed', pg_temp.ans(tok, 'b1', 'approved', NULL));
  PERFORM pg_temp.check_('nothing changed so far', pg_temp.post_state('b1') = 'draft pending' AND pg_temp.post_state('b4') = 'draft pending' AND pg_temp.post_state('e1') = 'draft pending'
    AND NOT EXISTS (SELECT 1 FROM public.approval_link_posts WHERE decision IS NOT NULL), pg_temp.post_state('b1'));

  -- ==================== Answers that are applied to the post ====================
  PERFORM pg_temp.expect('anon approves b1', '', 'scheduled', pg_temp.ans(tok, 'b1', 'approved', NULL));
  PERFORM pg_temp.check_('b1 is scheduled, reviewed with the rights of the link maker', pg_temp.post_state('b1') = 'scheduled approved 0a', pg_temp.post_state('b1'));
  PERFORM pg_temp.check_('the activity log has it', EXISTS (SELECT 1 FROM public.collab_activity WHERE workspace_id = pg_temp.ids('#f1')::uuid AND action = 'approved'
    AND entity_type = 'post' AND entity_id = pg_temp.ids('#b1') AND metadata ->> 'via' = 'client_link' AND user_id IS NULL));
  PERFORM pg_temp.check_('the author is notified', EXISTS (SELECT 1 FROM public.notifications WHERE user_id = pg_temp.ids('#0c')::uuid AND type = 'approval_approved'),
    (SELECT string_agg(type, ',') FROM public.notifications WHERE user_id = pg_temp.ids('#0c')::uuid));
  PERFORM pg_temp.expect('a second answer for b1 is refused', '', 'This post was already answered', pg_temp.ans(tok, 'b1', 'rejected', 'changed my mind'));
  PERFORM pg_temp.check_('b1 stays approved', pg_temp.post_state('b1') = 'scheduled approved 0a');
  PERFORM pg_temp.check_('the link still waits for the other posts', (SELECT status = 'pending' FROM public.collab_approvals WHERE id = l1));

  -- A client who is signed in to an account of their own, not in this workspace.
  PERFORM pg_temp.expect('a signed-in client asks for changes on b2', '0e', 'draft', pg_temp.ans(tok, 'b2', 'changes_requested', 'Use the new logo'));
  PERFORM pg_temp.check_('b2 is back with the author, with the note', pg_temp.post_state('b2') = 'draft rejected 0a'
    AND (SELECT approval_note = 'Changes requested through the client link: Use the new logo' FROM public.publishing_posts WHERE id = pg_temp.ids('#b2')::uuid), pg_temp.post_state('b2'));
  PERFORM pg_temp.check_('the link remembers the kind of answer', (SELECT decision = 'changes_requested' AND note = 'Use the new logo' AND decided_at IS NOT NULL
    FROM public.approval_link_posts WHERE approval_id = l1 AND post_id = pg_temp.ids('#b2')::uuid));
  PERFORM pg_temp.check_('the author is told about the rejection', EXISTS (SELECT 1 FROM public.notifications WHERE user_id = pg_temp.ids('#0c')::uuid AND type = 'approval_rejected'));
  PERFORM pg_temp.expect('a second answer for b2 is refused', '0e', 'This post was already answered', pg_temp.ans(tok, 'b2', 'approved', NULL));

  -- ==================== A post that no longer waits ====================
  PERFORM pg_temp.expect('in-app review still works', '0a', 'scheduled', 'SELECT review_post(''#b3'', ''approved'', NULL, @b3)');
  PERFORM pg_temp.check_('a link approval is queued like an in-app approval', (SELECT count(*) FROM public.publishing_queue WHERE post_id = pg_temp.ids('#b1')::uuid) = 1
    AND (SELECT count(*) FROM public.publishing_queue WHERE post_id = pg_temp.ids('#b3')::uuid) = 1);
  PERFORM pg_temp.expect('in-app review still refuses the author', '0c', 'Not allowed', 'SELECT review_post(''#b4'', ''approved'', NULL, @b4)');
  PERFORM pg_temp.expect('the link cannot answer a post that no longer waits', '', 'This post is not waiting for approval', pg_temp.ans(tok, 'b3', 'rejected', 'too late'));
  PERFORM pg_temp.check_('b3 keeps the in-app decision', pg_temp.post_state('b3') = 'scheduled approved 0a' AND (SELECT approval_note IS NULL FROM public.publishing_posts WHERE id = pg_temp.ids('#b3')::uuid));
  j := pg_temp.q('', format('SELECT get_approval_link(%L)::text', tok))::jsonb;
  PERFORM pg_temp.check_('the page shows answered, answered, closed', (SELECT string_agg(p ->> 'state', ',' ORDER BY p ->> 'id') FROM jsonb_array_elements(j -> 'posts') p) = 'answered,answered,closed', j::text);

  -- ==================== Expired, renewed and turned off ====================
  j := pg_temp.q('0a', format(mk, 'f1', '#b4', '', '', 1))::jsonb;
  tok2 := j ->> 'token'; l4 := (j ->> 'id')::uuid;
  PERFORM pg_temp.check_('a link without a title gets one', (SELECT entity_title = '1 post for review' FROM public.collab_approvals WHERE id = l4));
  UPDATE public.collab_approvals SET expires_at = now() - interval '1 second' WHERE id = l4;
  PERFORM pg_temp.expect('expired link shows no posts', '', '{"kind": "posts", "expired": true}', format('SELECT get_approval_link(%L)::text', tok2));
  PERFORM pg_temp.expect('expired link cannot answer', '', bad, pg_temp.ans(tok2, 'b4', 'approved', NULL));
  PERFORM pg_temp.check_('b4 still waits', pg_temp.post_state('b4') = 'draft pending');
  PERFORM pg_temp.expect('only the maker renews: manager', '0b', 'Only the person who made this link can renew it', format('SELECT renew_post_approval_link(%L, 7)::text', l4));
  PERFORM pg_temp.expect('only the maker renews: author', '0c', 'Only the person who made this link can renew it', format('SELECT renew_post_approval_link(%L, 7)::text', l4));
  PERFORM pg_temp.expect('only the maker renews: anon', '', 'no privilege', format('SELECT renew_post_approval_link(%L, 7)::text', l4));
  PERFORM pg_temp.expect('an old typed entry cannot be renewed into a post link', '0c', 'Only the person who made this link can renew it', 'SELECT renew_post_approval_link(''#e9'', 7)::text');
  tok3 := pg_temp.q('0a', format('SELECT renew_post_approval_link(%L, 7)::text', l4))::jsonb ->> 'token';
  PERFORM pg_temp.check_('the maker renews', tok3 ~ '^[0-9a-f]{64}$' AND tok3 <> tok2, tok3);
  PERFORM pg_temp.expect('the old token is dead', '', NULL, format('SELECT get_approval_link(%L)::text', tok2));
  PERFORM pg_temp.expect('the old token cannot answer', '', bad, pg_temp.ans(tok2, 'b4', 'approved', NULL));
  PERFORM pg_temp.expect('the new token reads', '', 'waiting', format('SELECT get_approval_link(%L) #>> ''{posts,0,state}''', tok3));
  PERFORM pg_temp.expect('author cannot turn a link off', '0c', 'Not allowed', format('SELECT revoke_post_approval_link(%L)', l4));
  PERFORM pg_temp.expect('other workspace cannot turn it off', '0f', 'Not allowed', format('SELECT revoke_post_approval_link(%L)', l4));
  PERFORM pg_temp.expect('the maker turns it off', '0a', '', format('SELECT revoke_post_approval_link(%L)', l4));
  PERFORM pg_temp.expect('a link turned off reads nothing', '', NULL, format('SELECT get_approval_link(%L)::text', tok3));
  PERFORM pg_temp.expect('a link turned off cannot answer', '', bad, pg_temp.ans(tok3, 'b4', 'approved', NULL));
  PERFORM pg_temp.check_('b4 still waits after all that', pg_temp.post_state('b4') = 'draft pending');

  -- ==================== A link of another workspace ====================
  tok4 := pg_temp.q('0f', format(mk, 'f2', '#e1', 'Other', '', 14))::jsonb ->> 'token';
  PERFORM pg_temp.expect('a link of f2 cannot answer a post of f1', '', not_part, pg_temp.ans(tok4, 'b4', 'approved', NULL));
  -- Even a row forced into the table does not cross the workspace.
  INSERT INTO public.approval_link_posts (approval_id, post_id, workspace_id)
    SELECT id, pg_temp.ids('#b4')::uuid, workspace_id FROM public.collab_approvals WHERE token_hash = encode(sha256(convert_to(tok4, 'UTF8')), 'hex');
  PERFORM pg_temp.expect('a forced row still cannot answer across workspaces', '', not_part, pg_temp.ans(tok4, 'b4', 'approved', NULL));
  PERFORM pg_temp.expect('a forced row is not shown across workspaces', '', 'e1', format('SELECT string_agg(right(p ->> ''id'', 2), '','') FROM jsonb_array_elements(get_approval_link(%L) -> ''posts'') p', tok4));
  PERFORM pg_temp.check_('b4 still waits, untouched by f2', pg_temp.post_state('b4') = 'draft pending');
  PERFORM pg_temp.expect('the link of f2 works for its own post', '', 'draft', pg_temp.ans(tok4, 'e1', 'rejected', 'No'));
  PERFORM pg_temp.check_('e1 is rejected by the rights of the f2 owner', pg_temp.post_state('e1') = 'draft rejected 0f', pg_temp.post_state('e1'));

  -- ==================== The link is only as strong as its maker ====================
  tok5 := pg_temp.q('0b', format(mk, 'f1', '#b6', 'By manager', '', 14))::jsonb ->> 'token';
  PERFORM pg_temp.check_('a manager makes a link', tok5 ~ '^[0-9a-f]{64}$', tok5);
  UPDATE public.workspace_members SET status = 'suspended' WHERE workspace_id = pg_temp.ids('#f1')::uuid AND user_id = pg_temp.ids('#0b')::uuid;
  PERFORM pg_temp.expect('the link of a suspended maker cannot answer', '', 'Not allowed', pg_temp.ans(tok5, 'b6', 'approved', NULL));
  PERFORM pg_temp.expect('a suspended maker cannot renew', '0b', 'Only the person who made this link can renew it',
    format('SELECT renew_post_approval_link(%L, 7)::text', (SELECT id FROM public.collab_approvals WHERE token_hash = encode(sha256(convert_to(tok5, 'UTF8')), 'hex'))));
  PERFORM pg_temp.check_('b6 still waits', pg_temp.post_state('b6') = 'draft pending');

  -- ==================== Old typed-text links stay readable ====================
  PERFORM pg_temp.expect('old link is read as text', '', 'text Old typed entry pending', 'SELECT concat_ws('' '', j ->> ''kind'', j ->> ''entity_title'', j ->> ''status'') FROM get_approval_link(''legacy-token-1234567890-abcdefghijklmnop'') j');
  PERFORM pg_temp.expect('old link has no posts', '', NULL, 'SELECT get_approval_link(''legacy-token-1234567890-abcdefghijklmnop'') ->> ''posts''');

  -- ==================== Rate limit ====================
  PERFORM set_config('request.headers', '{"x-forwarded-for":"203.0.113.9, 10.0.0.1"}', true);
  FOR i IN 1..60 LOOP
    PERFORM pg_temp.q('', 'SELECT get_approval_link(''0000000000000000000000000000000000000000000000000000000000000000'')::text');
  END LOOP;
  PERFORM pg_temp.expect('the 61st read in a minute from one address is refused', '', 'Too many requests. Try again in a minute.', format('SELECT get_approval_link(%L)::text', tok));
  FOR i IN 1..30 LOOP
    PERFORM pg_temp.q('', pg_temp.ans('0000000000000000000000000000000000000000000000000000000000000000', 'b6', 'approved', NULL));
  END LOOP;
  PERFORM pg_temp.expect('the 31st answer in a minute from one address is refused', '', 'Too many requests. Try again in a minute.', pg_temp.ans(tok4, 'e1', 'approved', NULL));
  PERFORM pg_temp.check_('failed answers are counted', (SELECT request_count = 30 FROM public.rate_limits WHERE identifier = 'approval_link_ip:203.0.113.9' AND function_name = 'approval_link_answer'));
  PERFORM pg_temp.check_('guessing leaves no row per guess', NOT EXISTS (SELECT 1 FROM public.rate_limits r WHERE r.identifier LIKE 'approval_link:%'
    AND NOT EXISTS (SELECT 1 FROM public.collab_approvals c WHERE 'approval_link:' || c.id::text = r.identifier)));
  PERFORM set_config('request.headers', '{"x-forwarded-for":"198.51.100.7"}', true);
  PERFORM pg_temp.expect('another address still reads', '', 'posts', format('SELECT get_approval_link(%L) ->> ''kind''', tok));
  PERFORM set_config('request.headers', '', true);
  UPDATE public.rate_limits SET request_count = 300 WHERE identifier = 'approval_link:' || l1::text AND function_name = 'approval_link_read';
  PERFORM pg_temp.expect('one link read too often is refused', '', 'Too many requests for this link. Try again later.', format('SELECT get_approval_link(%L)::text', tok));

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(translate(detail, '[]{}', '()()'), 140)) ORDER BY ok, n) FROM t_results);
END $$;
