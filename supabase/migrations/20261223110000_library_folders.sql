/*
  Library folders, tags and shared access (ADR-017, task T-438). Additive.

  - library_folders: folders of a workspace, one level of sub-folders.
  - Tags: one list for posts and library (public.post_tags). library_item_tags links a saved caption or media item to a tag;
    set_library_item_tags creates missing tags and replaces the links. The old tags text[] columns are no longer used.
  - folder_id on ai_content_library (saved posts and captions) and media_library (media).
  - Workspace members can see the saved captions of their workspace (new policy, same workspace_id as the library page already uses).
  - Viewing needs the 'library' right; changing needs it too and a role other than client.
  - list_library_items / library_folder_counts: paged, filtered read of both sources.
  - delete_library_folder: removes a folder; items are kept unless asked.
  Not applied by this task.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- Rights
-- ============================================================
CREATE OR REPLACE FUNCTION public.library_can(p_workspace_id uuid, p_user_id uuid, p_edit boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    public.has_workspace_permission(p_workspace_id, p_user_id, 'library')
    AND (NOT p_edit OR public.workspace_role(p_workspace_id, p_user_id) IN ('owner', 'admin', 'manager', 'content_creator')),
    false);
$$;
REVOKE ALL ON FUNCTION public.library_can(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.library_can(uuid, uuid, boolean) TO authenticated, service_role;

-- ============================================================
-- Tables
-- ============================================================
CREATE TABLE IF NOT EXISTS public.library_folders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  parent_id    uuid REFERENCES public.library_folders(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  created_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS library_folders_name_uq
  ON public.library_folders (workspace_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
CREATE INDEX IF NOT EXISTS library_folders_parent_idx ON public.library_folders (parent_id);

CREATE TABLE IF NOT EXISTS public.library_item_tags (
  item_id      uuid NOT NULL,
  item_source  text NOT NULL CHECK (item_source IN ('caption', 'media')),
  tag_id       uuid NOT NULL REFERENCES public.post_tags(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, item_source, tag_id)
);
CREATE INDEX IF NOT EXISTS library_item_tags_tag_idx ON public.library_item_tags (tag_id);

ALTER TABLE public.ai_content_library ADD COLUMN IF NOT EXISTS folder_id uuid REFERENCES public.library_folders(id) ON DELETE SET NULL;
ALTER TABLE public.media_library      ADD COLUMN IF NOT EXISTS folder_id uuid REFERENCES public.library_folders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ai_content_library_folder_idx ON public.ai_content_library (folder_id) WHERE folder_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS media_library_folder_idx ON public.media_library (folder_id) WHERE folder_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_content_library_workspace_idx ON public.ai_content_library (workspace_id) WHERE workspace_id IS NOT NULL;

-- ============================================================
-- Row security
-- ============================================================
ALTER TABLE public.library_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_item_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS library_folders_select ON public.library_folders;
CREATE POLICY library_folders_select ON public.library_folders FOR SELECT TO authenticated
  USING (public.library_can(workspace_id, auth.uid(), false));
DROP POLICY IF EXISTS library_folders_insert ON public.library_folders;
CREATE POLICY library_folders_insert ON public.library_folders FOR INSERT TO authenticated
  WITH CHECK (public.library_can(workspace_id, auth.uid(), true) AND created_by = auth.uid());
DROP POLICY IF EXISTS library_folders_update ON public.library_folders;
CREATE POLICY library_folders_update ON public.library_folders FOR UPDATE TO authenticated
  USING (public.library_can(workspace_id, auth.uid(), true)) WITH CHECK (public.library_can(workspace_id, auth.uid(), true));
DROP POLICY IF EXISTS library_folders_delete ON public.library_folders;
CREATE POLICY library_folders_delete ON public.library_folders FOR DELETE TO authenticated
  USING (public.library_can(workspace_id, auth.uid(), true));

DROP POLICY IF EXISTS library_item_tags_select ON public.library_item_tags;
CREATE POLICY library_item_tags_select ON public.library_item_tags FOR SELECT TO authenticated
  USING (public.library_can(workspace_id, auth.uid(), false));
-- Changes go through set_library_item_tags (no direct insert or delete).
REVOKE ALL ON public.library_item_tags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.library_item_tags TO authenticated;
GRANT ALL ON public.library_item_tags TO service_role;

-- Library members can read the shared tag list (post_tags is otherwise limited to people who publish).
DROP POLICY IF EXISTS pt_library_select ON public.post_tags;
CREATE POLICY pt_library_select ON public.post_tags FOR SELECT TO authenticated
  USING (public.library_can(workspace_id, auth.uid(), false));

-- Links go away with their item.
CREATE OR REPLACE FUNCTION public.clean_library_item_tags()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM library_item_tags WHERE item_id = OLD.id AND item_source = TG_ARGV[0];
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS ai_content_library_tags_clean ON public.ai_content_library;
CREATE TRIGGER ai_content_library_tags_clean AFTER DELETE ON public.ai_content_library
  FOR EACH ROW EXECUTE FUNCTION public.clean_library_item_tags('caption');
DROP TRIGGER IF EXISTS media_library_tags_clean ON public.media_library;
CREATE TRIGGER media_library_tags_clean AFTER DELETE ON public.media_library
  FOR EACH ROW EXECUTE FUNCTION public.clean_library_item_tags('media');

-- Saved captions of a workspace are readable and editable by the library members of that workspace.
-- Deleting stays with the person who saved it (existing policy).
DROP POLICY IF EXISTS ai_content_library_team_select ON public.ai_content_library;
CREATE POLICY ai_content_library_team_select ON public.ai_content_library FOR SELECT TO authenticated
  USING (workspace_id IS NOT NULL AND public.library_can(workspace_id, auth.uid(), false));
DROP POLICY IF EXISTS ai_content_library_team_update ON public.ai_content_library;
CREATE POLICY ai_content_library_team_update ON public.ai_content_library FOR UPDATE TO authenticated
  USING (workspace_id IS NOT NULL AND public.library_can(workspace_id, auth.uid(), true))
  WITH CHECK (workspace_id IS NOT NULL AND public.library_can(workspace_id, auth.uid(), true));

-- ============================================================
-- Guards
-- ============================================================
-- One level of sub-folders; a parent in the same workspace; updated_at.
CREATE OR REPLACE FUNCTION public.guard_library_folder()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_parent record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'A folder cannot move to another workspace';
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT workspace_id, parent_id INTO v_parent FROM library_folders WHERE id = NEW.parent_id;
    IF NOT FOUND OR v_parent.workspace_id <> NEW.workspace_id THEN RAISE EXCEPTION 'Parent folder not found'; END IF;
    IF v_parent.parent_id IS NOT NULL THEN RAISE EXCEPTION 'Folders can only go one level deep'; END IF;
    IF NEW.parent_id = NEW.id THEN RAISE EXCEPTION 'A folder cannot be inside itself'; END IF;
    IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM library_folders WHERE parent_id = NEW.id) THEN
      RAISE EXCEPTION 'A folder with sub-folders cannot go inside another folder';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS library_folders_guard ON public.library_folders;
CREATE TRIGGER library_folders_guard BEFORE INSERT OR UPDATE ON public.library_folders
  FOR EACH ROW EXECUTE FUNCTION public.guard_library_folder();

-- Changing the folder of an item needs the edit right, and the folder must be in the item's workspace.
CREATE OR REPLACE FUNCTION public.guard_library_item()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid; v_folder_ws uuid;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.folder_id IS NOT DISTINCT FROM OLD.folder_id THEN
    RETURN NEW;
  END IF;
  v_ws := NEW.workspace_id;
  IF NEW.folder_id IS NOT NULL THEN
    SELECT workspace_id INTO v_folder_ws FROM library_folders WHERE id = NEW.folder_id;
    IF v_folder_ws IS DISTINCT FROM v_ws THEN RAISE EXCEPTION 'Folder not found in this workspace'; END IF;
  END IF;
  IF v_ws IS NOT NULL AND NEW.folder_id IS NOT NULL
     AND NOT public.library_can(v_ws, auth.uid(), true) THEN
    RAISE EXCEPTION 'Your role cannot change the library';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_content_library_guard ON public.ai_content_library;
CREATE TRIGGER ai_content_library_guard BEFORE INSERT OR UPDATE ON public.ai_content_library
  FOR EACH ROW EXECUTE FUNCTION public.guard_library_item();
DROP TRIGGER IF EXISTS media_library_guard ON public.media_library;
CREATE TRIGGER media_library_guard BEFORE INSERT OR UPDATE ON public.media_library
  FOR EACH ROW EXECUTE FUNCTION public.guard_library_item();

-- ============================================================
-- Reading
-- ============================================================
-- Items of both sources. p_types: 'caption', 'image', 'video', 'document', 'audio', 'other'.
-- p_folder_id includes its sub-folders; p_unfiled = only items without a folder.
CREATE OR REPLACE FUNCTION public.list_library_items(
  p_workspace_id uuid, p_folder_id uuid DEFAULT NULL, p_unfiled boolean DEFAULT false,
  p_search text DEFAULT NULL, p_types text[] DEFAULT NULL, p_tags text[] DEFAULT NULL, p_creator uuid DEFAULT NULL,
  p_sort text DEFAULT 'created', p_dir text DEFAULT 'desc', p_limit int DEFAULT 24, p_offset int DEFAULT 0)
RETURNS TABLE (id uuid, source text, item_type text, name text, content text, file_url text, platform text,
               tags text[], folder_id uuid, creator_id uuid, creator_name text, created_at timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_search text := nullif(btrim(coalesce(p_search, '')), '');
BEGIN
  IF v_uid IS NULL OR p_workspace_id IS NULL OR NOT public.library_can(p_workspace_id, v_uid, false) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  WITH folders AS (
    SELECT f.id FROM library_folders f
    WHERE p_folder_id IS NOT NULL AND f.workspace_id = p_workspace_id AND (f.id = p_folder_id OR f.parent_id = p_folder_id)
  ), src AS (
    SELECT c.id, 'caption'::text AS source, 'caption'::text AS item_type,
           coalesce(nullif(c.title, ''), left(c.content, 60)) AS name, c.content, NULL::text AS file_url, c.platform,
           coalesce((SELECT array_agg(t.name ORDER BY t.name) FROM library_item_tags l JOIN post_tags t ON t.id = l.tag_id WHERE l.item_id = c.id AND l.item_source = 'caption'), '{}') AS tags, c.folder_id, c.user_id AS creator_id, c.created_at
    FROM ai_content_library c WHERE c.workspace_id = p_workspace_id
    UNION ALL
    SELECT m.id, 'media', coalesce(m.file_type, 'other'), m.name, coalesce(m.alt_text, ''), m.file_url, NULL::text,
           coalesce((SELECT array_agg(t.name ORDER BY t.name) FROM library_item_tags l JOIN post_tags t ON t.id = l.tag_id WHERE l.item_id = m.id AND l.item_source = 'media'), '{}'), m.folder_id, m.uploaded_by, m.created_at
    FROM media_library m WHERE m.workspace_id = p_workspace_id
  ), filtered AS (
    SELECT s.*, coalesce(u.full_name, '') AS creator_name
    FROM src s LEFT JOIN users_profile u ON u.id = s.creator_id
    WHERE (p_folder_id IS NULL OR s.folder_id IN (SELECT fo.id FROM folders fo))
      AND (NOT p_unfiled OR s.folder_id IS NULL)
      AND (p_types IS NULL OR cardinality(p_types) = 0 OR s.item_type = ANY (p_types))
      AND (p_tags IS NULL OR cardinality(p_tags) = 0 OR EXISTS (SELECT 1 FROM unnest(s.tags) x WHERE lower(x) IN (SELECT lower(y) FROM unnest(p_tags) y)))
      AND (p_creator IS NULL OR s.creator_id = p_creator)
      AND (v_search IS NULL OR s.name ILIKE '%' || replace(replace(v_search, '%', '\%'), '_', '\_') || '%'
           OR s.content ILIKE '%' || replace(replace(v_search, '%', '\%'), '_', '\_') || '%'
           OR EXISTS (SELECT 1 FROM unnest(s.tags) t WHERE t ILIKE '%' || replace(replace(v_search, '%', '\%'), '_', '\_') || '%'))
  )
  SELECT f.id, f.source, f.item_type, f.name, f.content, f.file_url, f.platform, f.tags, f.folder_id,
         f.creator_id, f.creator_name, f.created_at, count(*) OVER ()
  FROM filtered f
  ORDER BY
    CASE WHEN p_sort = 'name' AND p_dir = 'asc' THEN lower(f.name) END ASC,
    CASE WHEN p_sort = 'name' AND p_dir <> 'asc' THEN lower(f.name) END DESC,
    CASE WHEN p_sort <> 'name' AND p_dir = 'asc' THEN f.created_at END ASC,
    CASE WHEN p_sort <> 'name' AND p_dir <> 'asc' THEN f.created_at END DESC,
    f.id
  LIMIT greatest(1, least(coalesce(p_limit, 24), 200)) OFFSET greatest(coalesce(p_offset, 0), 0);
END $$;

-- Number of items per folder, and the number without a folder (folder_id NULL).
CREATE OR REPLACE FUNCTION public.library_folder_counts(p_workspace_id uuid)
RETURNS TABLE (folder_id uuid, item_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR p_workspace_id IS NULL OR NOT public.library_can(p_workspace_id, auth.uid(), false) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT x.folder_id, count(*) FROM (
    SELECT c.folder_id FROM ai_content_library c WHERE c.workspace_id = p_workspace_id
    UNION ALL
    SELECT m.folder_id FROM media_library m WHERE m.workspace_id = p_workspace_id
  ) x GROUP BY x.folder_id;
END $$;

-- Creators that have items, for the filter.
CREATE OR REPLACE FUNCTION public.library_creators(p_workspace_id uuid)
RETURNS TABLE (user_id uuid, full_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR p_workspace_id IS NULL OR NOT public.library_can(p_workspace_id, auth.uid(), false) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT u.id, coalesce(nullif(u.full_name, ''), u.email) FROM users_profile u WHERE u.id IN (
    SELECT c.user_id FROM ai_content_library c WHERE c.workspace_id = p_workspace_id
    UNION SELECT m.uploaded_by FROM media_library m WHERE m.workspace_id = p_workspace_id)
  ORDER BY 2;
END $$;

-- ============================================================
-- Tags of an item. Creates missing names in post_tags (the shared list), replaces the links. Max 10 tags per item.
-- ============================================================
CREATE OR REPLACE FUNCTION public.set_library_item_tags(p_item_id uuid, p_source text, p_names text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid; v_names text[]; v_name text; v_tag uuid; v_ids uuid[] := '{}';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_source = 'caption' THEN SELECT workspace_id INTO v_ws FROM ai_content_library WHERE id = p_item_id;
  ELSIF p_source = 'media' THEN SELECT workspace_id INTO v_ws FROM media_library WHERE id = p_item_id;
  ELSE RAISE EXCEPTION 'Not allowed'; END IF;
  IF v_ws IS NULL OR NOT public.library_can(v_ws, auth.uid(), true) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT coalesce(array_agg(n ORDER BY o), '{}') INTO v_names FROM (
    SELECT DISTINCT ON (lower(n)) n, o FROM (
      SELECT btrim(x) AS n, o FROM unnest(coalesce(p_names, '{}')) WITH ORDINALITY AS u(x, o)) q
    WHERE n <> '' ORDER BY lower(n), o) d;
  IF cardinality(v_names) > 10 THEN RAISE EXCEPTION 'An item can have 10 tags at most'; END IF;
  FOREACH v_name IN ARRAY v_names LOOP
    IF length(v_name) > 40 THEN RAISE EXCEPTION 'A tag can have 40 characters at most'; END IF;
    SELECT id INTO v_tag FROM post_tags WHERE workspace_id = v_ws AND lower(name) = lower(v_name);
    IF v_tag IS NULL THEN
      INSERT INTO post_tags (workspace_id, name, created_by) VALUES (v_ws, v_name, auth.uid()) RETURNING id INTO v_tag;
    END IF;
    v_ids := v_ids || v_tag;
  END LOOP;
  DELETE FROM library_item_tags WHERE item_id = p_item_id AND item_source = p_source;
  INSERT INTO library_item_tags (item_id, item_source, tag_id, workspace_id)
    SELECT p_item_id, p_source, t, v_ws FROM unnest(v_ids) t;
END $$;

-- ============================================================
-- Deleting a folder. Items stay (unfiled) unless p_delete_items. Media rows of the folder must be
-- removed by the app first (it also removes the stored files); this removes the saved captions and the folder.
-- Returns the number of captions deleted.
-- ============================================================
CREATE OR REPLACE FUNCTION public.delete_library_folder(p_folder_id uuid, p_delete_items boolean DEFAULT false)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid; v_n int := 0;
BEGIN
  SELECT workspace_id INTO v_ws FROM library_folders WHERE id = p_folder_id;
  IF auth.uid() IS NULL OR v_ws IS NULL OR NOT public.library_can(v_ws, auth.uid(), true) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF p_delete_items THEN
    DELETE FROM ai_content_library WHERE folder_id IN (SELECT id FROM library_folders WHERE id = p_folder_id OR parent_id = p_folder_id);
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  DELETE FROM library_folders WHERE id = p_folder_id;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.list_library_items(uuid, uuid, boolean, text, text[], text[], uuid, text, text, int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.library_folder_counts(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_library_item_tags(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_library_item_tags(uuid, text, text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.library_creators(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_library_folder(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_library_items(uuid, uuid, boolean, text, text[], text[], uuid, text, text, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.library_folder_counts(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.library_creators(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_library_folder(uuid, boolean) TO authenticated;
