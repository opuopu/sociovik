SET LOCAL lock_timeout = '5s';
/*
  Mentions in post comments, and a lock on the PDF of a waiting post. Additive.
  - post_comments.mentioned_user_ids: who was mentioned in a comment.
  - list_post_mentionable(): the teammates who can open the comments of one post. Nobody else can be mentioned.
  - add_post_comment_mentions(): saves the comment and tells each mentioned teammate (event 'mention').
    Ids of people without access to the post are dropped, so a mention never shows a post to someone new.
  - post_media_locked() also covers the LinkedIn document (metadata.linkedin.document.url) of a post that
    waits, is approved or is about to be published, the same as its images and videos.
*/
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS mentioned_user_ids uuid[] NOT NULL DEFAULT '{}';

-- Same rule as can_comment_on_post(), for any person. Only called by the functions below.
CREATE OR REPLACE FUNCTION public.user_can_comment_on_post(p_user_id uuid, p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((
    SELECT p_user_id IS NOT NULL AND p.workspace_id IS NOT NULL
      AND public.workspace_role(p.workspace_id, p_user_id) IS NOT NULL
      AND (p.user_id = p_user_id
        OR (public.workspace_role(p.workspace_id, p_user_id) <> 'client'
            AND (p.social_account_id IS NULL OR public.can_use_account(p_user_id, p.social_account_id, 'view'))))
    FROM public.publishing_posts p WHERE p.id = p_post_id
  ), false);
$$;
REVOKE ALL ON FUNCTION public.user_can_comment_on_post(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_can_comment_on_post(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.list_post_mentionable(p_post_id uuid)
RETURNS TABLE (user_id uuid, name text, mine boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid;
BEGIN
  IF NOT public.can_comment_on_post(p_post_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT p.workspace_id INTO v_ws FROM public.publishing_posts p WHERE p.id = p_post_id;
  RETURN QUERY
    SELECT x.uid, coalesce(nullif(btrim(u.full_name), ''), 'Team member'), x.uid = auth.uid()
    FROM (SELECT w.owner_id AS uid FROM public.workspaces w WHERE w.id = v_ws
          UNION
          SELECT m.user_id FROM public.workspace_members m
          WHERE m.workspace_id = v_ws AND m.status = 'active' AND m.user_id IS NOT NULL) x
    LEFT JOIN public.users_profile u ON u.id = x.uid
    WHERE public.user_can_comment_on_post(x.uid, p_post_id)
    ORDER BY 2, 1
    LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION public.list_post_mentionable(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_post_mentionable(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.add_post_comment_mentions(p_post_id uuid, p_body text, p_mentions uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_ws uuid;
  v_id uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_ids uuid[];
  v_name text;
  v_user uuid;
BEGIN
  IF NOT public.can_comment_on_post(p_post_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF char_length(v_body) = 0 OR char_length(v_body) > 2000 THEN
    RAISE EXCEPTION 'A comment needs 1 to 2000 characters';
  END IF;
  IF coalesce(cardinality(p_mentions), 0) > 20 THEN RAISE EXCEPTION 'A comment can mention at most 20 people'; END IF;
  SELECT p.workspace_id INTO v_ws FROM public.publishing_posts p WHERE p.id = p_post_id;

  -- Only teammates who can already open this post. The writer is never told about their own comment.
  SELECT coalesce(array_agg(DISTINCT m.id), '{}') INTO v_ids
  FROM unnest(coalesce(p_mentions, '{}')) AS m(id)
  WHERE m.id IS NOT NULL AND m.id <> auth.uid() AND public.user_can_comment_on_post(m.id, p_post_id);

  INSERT INTO public.post_comments (post_id, workspace_id, user_id, body, mentioned_user_ids)
  VALUES (p_post_id, v_ws, auth.uid(), v_body, v_ids) RETURNING post_comments.id INTO v_id;

  SELECT coalesce(nullif(btrim(u.full_name), ''), 'A teammate') INTO v_name FROM public.users_profile u WHERE u.id = auth.uid();
  v_name := coalesce(v_name, 'A teammate');
  FOREACH v_user IN ARRAY v_ids LOOP
    PERFORM public.push_notification(v_user, v_ws, 'mentioned', 'mention', p_post_id::text, ARRAY[v_id::text],
      v_name || ' mentioned you in a comment', left(v_body, 300),
      v_name || ' mentioned you in %s comments', 'Open the post to read them.', '/dashboard/publish/posts');
  END LOOP;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.add_post_comment_mentions(uuid, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_post_comment_mentions(uuid, text, uuid[]) TO authenticated, service_role;

-- ============================================================
-- THE PDF OF A WAITING POST CANNOT BE SWAPPED OR DELETED
-- ============================================================
CREATE INDEX IF NOT EXISTS publishing_posts_locked_document_idx ON public.publishing_posts
  USING gin (public.post_media_paths(ARRAY[metadata #>> '{linkedin,document,url}']))
  WHERE (metadata #>> '{linkedin,document,url}') IS NOT NULL
    AND (status IN ('scheduled', 'queued', 'publishing')
     OR (approval_status IN ('pending', 'approved') AND status IS DISTINCT FROM 'published'));

CREATE OR REPLACE FUNCTION public.post_media_locked(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(split_part(p_name, '/', 1) = auth.uid()::text, false) AND (EXISTS (
    SELECT 1 FROM publishing_posts
    WHERE public.post_media_paths(media_urls) @> ARRAY[p_name]
      AND (status IN ('scheduled', 'queued', 'publishing')
     OR (approval_status IN ('pending', 'approved') AND status IS DISTINCT FROM 'published')))
  OR EXISTS (
    SELECT 1 FROM publishing_posts
    WHERE (metadata #>> '{linkedin,document,url}') IS NOT NULL
      AND public.post_media_paths(ARRAY[metadata #>> '{linkedin,document,url}']) @> ARRAY[p_name]
      AND (status IN ('scheduled', 'queued', 'publishing')
     OR (approval_status IN ('pending', 'approved') AND status IS DISTINCT FROM 'published'))));
$$;
