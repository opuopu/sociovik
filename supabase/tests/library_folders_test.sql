-- Tests for 20261223110000_library_folders.sql. Ends by raising an exception with the results: nothing is saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
GRANT ALL ON t_results TO PUBLIC; GRANT ALL ON SEQUENCE t_results_n_seq TO PUBLIC;
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE p_detail END) $$;

-- 0a owner, 0b manager+library, 0c creator without option, 0d client+library, 0e manager+library (other workspace), 0f outsider
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role)
SELECT pg_temp.u(x), 'l' || x || '@library.example', now(), 'authenticated', 'authenticated' FROM unnest(ARRAY['0a','0b','0c','0d','0e','0f']) x;
INSERT INTO public.users_profile (id, email, full_name)
SELECT pg_temp.u(x), 'l' || x || '@library.example', 'User ' || x FROM unnest(ARRAY['0a','0b','0c','0d','0e','0f']) x
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.workspaces (id, name, owner_id) VALUES (pg_temp.u('f1'), 'Library WS', pg_temp.u('0a')), (pg_temp.u('f2'), 'Other WS', pg_temp.u('0e'));
INSERT INTO public.workspace_members (workspace_id, user_id, role, status, permissions) VALUES
  (pg_temp.u('f1'), pg_temp.u('0a'), 'admin', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0b'), 'manager', 'active', '{library}'),
  (pg_temp.u('f1'), pg_temp.u('0c'), 'content_creator', 'active', '{}'),
  (pg_temp.u('f1'), pg_temp.u('0d'), 'client', 'active', '{library}'),
  (pg_temp.u('f2'), pg_temp.u('0e'), 'admin', 'active', '{}');

INSERT INTO public.library_folders (id, workspace_id, name, created_by) VALUES
  (pg_temp.u('a1'), pg_temp.u('f1'), 'Offers', pg_temp.u('0a')),
  (pg_temp.u('a9'), pg_temp.u('f2'), 'Other', pg_temp.u('0e'));
INSERT INTO public.library_folders (id, workspace_id, parent_id, name, created_by) VALUES
  (pg_temp.u('a2'), pg_temp.u('f1'), pg_temp.u('a1'), 'Winter', pg_temp.u('0a'));
INSERT INTO public.ai_content_library (id, user_id, workspace_id, title, content, platform, tags, folder_id) VALUES
  (pg_temp.u('c1'), pg_temp.u('0a'), pg_temp.u('f1'), 'Sale caption', 'Big winter sale', 'facebook', '{sale}', pg_temp.u('a2')),
  (pg_temp.u('c2'), pg_temp.u('0b'), pg_temp.u('f1'), '', 'Hello world post', 'instagram', '{}', NULL),
  (pg_temp.u('c3'), pg_temp.u('0e'), pg_temp.u('f2'), 'Secret', 'Other workspace text', 'facebook', '{}', NULL);
INSERT INTO public.media_library (id, workspace_id, name, file_url, file_type, tags, uploaded_by, folder_id) VALUES
  (pg_temp.u('d1'), pg_temp.u('f1'), 'banner.png', 'https://x.example/banner.png', 'image', '{sale,banner}', pg_temp.u('0b'), pg_temp.u('a1')),
  (pg_temp.u('d2'), pg_temp.u('f1'), 'clip.mp4', 'https://x.example/clip.mp4', 'video', '{}', pg_temp.u('0a'), NULL);

INSERT INTO public.post_tags (id, workspace_id, name) VALUES (pg_temp.u('e1'), pg_temp.u('f1'), 'sale'), (pg_temp.u('e2'), pg_temp.u('f1'), 'banner');
INSERT INTO public.library_item_tags (item_id, item_source, tag_id, workspace_id) VALUES
  (pg_temp.u('c1'), 'caption', pg_temp.u('e1'), pg_temp.u('f1')),
  (pg_temp.u('d1'), 'media', pg_temp.u('e1'), pg_temp.u('f1')),
  (pg_temp.u('d1'), 'media', pg_temp.u('e2'), pg_temp.u('f1'));

DO $$
DECLARE r text; n bigint; v text[];
BEGIN
  -- reading
  PERFORM pg_temp.as_user('0b');
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'));
  PERFORM pg_temp.check_('manager with library sees 4 items of the workspace only', n = 4, n::text);
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'), pg_temp.u('a1'));
  PERFORM pg_temp.check_('folder filter includes the sub-folder', n = 2, n::text);
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'), NULL, true);
  PERFORM pg_temp.check_('unfiled filter', n = 2, n::text);
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'), NULL, false, NULL, ARRAY['image']);
  PERFORM pg_temp.check_('type filter', n = 1, n::text);
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'), NULL, false, NULL, NULL, ARRAY['sale']);
  PERFORM pg_temp.check_('tag filter', n = 2, n::text);
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'), NULL, false, NULL, NULL, NULL, pg_temp.u('0b'));
  PERFORM pg_temp.check_('creator filter', n = 2, n::text);
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'), NULL, false, '50%');
  PERFORM pg_temp.check_('search treats % as plain text', n = 0, n::text);
  SELECT name INTO r FROM list_library_items(pg_temp.u('f1'), NULL, false, 'winter');
  PERFORM pg_temp.check_('search finds a caption by text', r = 'Sale caption', r);
  SELECT string_agg(name, ',' ORDER BY ord) INTO r FROM (SELECT name, row_number() OVER () ord FROM list_library_items(pg_temp.u('f1'), NULL, false, NULL, NULL, NULL, NULL, 'name', 'asc')) q;
  PERFORM pg_temp.check_('sort by name ascending', r = 'banner.png,clip.mp4,Hello world post,Sale caption', r);
  SELECT total_count INTO n FROM list_library_items(pg_temp.u('f1'), NULL, false, NULL, NULL, NULL, NULL, 'created', 'desc', 1, 0);
  PERFORM pg_temp.check_('paging returns the total', n = 4, n::text);
  SELECT count(*) INTO n FROM library_folder_counts(pg_temp.u('f1'));
  PERFORM pg_temp.check_('folder counts', n = 3, n::text);
  BEGIN PERFORM list_library_items(pg_temp.u('f2')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('manager cannot list another workspace', r = 'denied', r);
  SELECT count(*) INTO n FROM ai_content_library WHERE id = pg_temp.u('c1');
  PERFORM pg_temp.check_('manager reads a teammate caption directly', n = 1, n::text);
  SELECT count(*) INTO n FROM ai_content_library WHERE id = pg_temp.u('c3');
  PERFORM pg_temp.check_('manager cannot read captions of another workspace', n = 0, n::text);
  RESET ROLE;

  PERFORM pg_temp.as_user('0c');
  BEGIN PERFORM list_library_items(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('creator without the library option cannot list', r = 'denied', r);
  PERFORM pg_temp.as_user('0f');
  BEGIN PERFORM library_folder_counts(pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  SELECT count(*) INTO n FROM library_folders;
  RESET ROLE;
  PERFORM pg_temp.check_('outsider cannot count or see folders', r = 'denied' AND n = 0, r || n::text);

  -- client: view only
  PERFORM pg_temp.as_user('0d');
  SELECT count(*) INTO n FROM list_library_items(pg_temp.u('f1'));
  PERFORM pg_temp.check_('client with library can view', n = 4, n::text);
  BEGIN INSERT INTO library_folders (workspace_id, name, created_by) VALUES (pg_temp.u('f1'), 'Client folder', pg_temp.u('0d')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('client cannot create a folder', r = 'denied', r);
  BEGIN PERFORM set_library_item_tags(pg_temp.u('d2'), 'media', ARRAY['x']); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('client cannot change tags of media', r = 'denied', r);
  BEGIN PERFORM delete_library_folder(pg_temp.u('a1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('client cannot delete a folder', r = 'denied', r);

  -- manager: edit
  PERFORM pg_temp.as_user('0b');
  INSERT INTO library_folders (id, workspace_id, name, created_by) VALUES (pg_temp.u('a3'), pg_temp.u('f1'), 'Ideas', pg_temp.u('0b'));
  UPDATE library_folders SET name = 'Ideas 2' WHERE id = pg_temp.u('a3');
  PERFORM pg_temp.check_('manager creates and renames a folder', (SELECT name FROM library_folders WHERE id = pg_temp.u('a3')) = 'Ideas 2');
  BEGIN INSERT INTO library_folders (workspace_id, name, created_by) VALUES (pg_temp.u('f1'), ' ideas 2 ', pg_temp.u('0b')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('same folder name twice is refused', r = 'denied', r);
  BEGIN INSERT INTO library_folders (workspace_id, parent_id, name, created_by) VALUES (pg_temp.u('f1'), pg_temp.u('a2'), 'Deep', pg_temp.u('0b')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  PERFORM pg_temp.check_('a third level is refused', r = 'Folders can only go one level deep', r);
  BEGIN UPDATE library_folders SET parent_id = pg_temp.u('a3') WHERE id = pg_temp.u('a1'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := SQLERRM; END;
  PERFORM pg_temp.check_('a folder with sub-folders cannot become a sub-folder', r = 'A folder with sub-folders cannot go inside another folder', r);
  BEGIN INSERT INTO library_folders (workspace_id, parent_id, name, created_by) VALUES (pg_temp.u('f1'), pg_temp.u('a9'), 'X', pg_temp.u('0b')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('parent from another workspace is refused', r = 'denied', r);
  UPDATE media_library SET folder_id = pg_temp.u('a3') WHERE id = pg_temp.u('d2');
  PERFORM pg_temp.check_('manager files and tags media', (SELECT folder_id = pg_temp.u('a3') FROM media_library WHERE id = pg_temp.u('d2')));
  UPDATE ai_content_library SET folder_id = pg_temp.u('a3') WHERE id = pg_temp.u('c1');
  PERFORM pg_temp.check_('manager files and tags a teammate caption', (SELECT folder_id = pg_temp.u('a3') FROM ai_content_library WHERE id = pg_temp.u('c1')));
  BEGIN UPDATE media_library SET folder_id = pg_temp.u('a9') WHERE id = pg_temp.u('d2'); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('folder of another workspace is refused for an item', r = 'denied', r);
  BEGIN DELETE FROM ai_content_library WHERE id = pg_temp.u('c1'); n := 1; END;
  SELECT count(*) INTO n FROM ai_content_library WHERE id = pg_temp.u('c1');
  PERFORM pg_temp.check_('manager cannot delete a teammate caption directly', n = 1, n::text);
  RESET ROLE;

  -- delete a folder, items kept
  PERFORM pg_temp.as_user('0b');
  PERFORM delete_library_folder(pg_temp.u('a3'), false);
  RESET ROLE;
  PERFORM pg_temp.check_('deleting a folder keeps its items', (SELECT count(*) FROM media_library WHERE id = pg_temp.u('d2') AND folder_id IS NULL) = 1
    AND (SELECT count(*) FROM ai_content_library WHERE id = pg_temp.u('c1') AND folder_id IS NULL) = 1);

  -- delete a folder with its captions
  PERFORM pg_temp.as_user('0a');
  PERFORM delete_library_folder(pg_temp.u('a1'), true);
  RESET ROLE;
  PERFORM pg_temp.check_('delete with items removes the sub-folder and captions',
    (SELECT count(*) FROM library_folders WHERE id IN (pg_temp.u('a1'), pg_temp.u('a2'))) = 0
    AND (SELECT count(*) FROM ai_content_library WHERE id = pg_temp.u('c1')) = 1
    AND (SELECT folder_id FROM media_library WHERE id = pg_temp.u('d1')) IS NULL);

  -- tags (shared post_tags list)
  PERFORM pg_temp.as_user('0b');
  PERFORM set_library_item_tags(pg_temp.u('d2'), 'media', ARRAY['Sale', ' promo ', 'SALE']);
  RESET ROLE;
  PERFORM pg_temp.check_('tags reuse existing names ignoring case and create new ones in post_tags',
    (SELECT count(*) FROM post_tags WHERE workspace_id = pg_temp.u('f1')) = 3
    AND (SELECT count(*) FROM library_item_tags WHERE item_id = pg_temp.u('d2')) = 2);
  PERFORM pg_temp.as_user('0b');
  SELECT tags INTO v FROM list_library_items(pg_temp.u('f1')) WHERE id = pg_temp.u('d2');
  PERFORM pg_temp.check_('list shows tag names from the links', v = ARRAY['promo','sale'], v::text);
  PERFORM set_library_item_tags(pg_temp.u('d2'), 'media', ARRAY[]::text[]);
  SELECT count(*) INTO n FROM library_item_tags WHERE item_id = pg_temp.u('d2');
  PERFORM pg_temp.check_('empty list removes the links', n = 0, n::text);
  BEGIN PERFORM set_library_item_tags(pg_temp.u('c3'), 'caption', ARRAY['x']); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('cannot tag an item of another workspace', r = 'denied', r);
  BEGIN INSERT INTO library_item_tags VALUES (pg_temp.u('d2'), 'media', pg_temp.u('e1'), pg_temp.u('f1')); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  PERFORM pg_temp.check_('no direct insert into the link table', r = 'denied', r);
  RESET ROLE;
  PERFORM pg_temp.as_user('0d');
  SELECT count(*) INTO n FROM library_item_tags;
    BEGIN PERFORM set_library_item_tags(pg_temp.u('d2'), 'media', ARRAY['Nope']); r := 'allowed'; EXCEPTION WHEN OTHERS THEN r := 'denied'; END;
  RESET ROLE;
  PERFORM pg_temp.check_('client sees tags but cannot change them', n = 3 AND r = 'denied', n::text || r);
  DELETE FROM media_library WHERE id = pg_temp.u('d1');
  PERFORM pg_temp.check_('deleting an item removes its links', (SELECT count(*) FROM library_item_tags WHERE item_id = pg_temp.u('d1')) = 0);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
