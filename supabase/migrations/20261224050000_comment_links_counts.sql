SET LOCAL lock_timeout = '5s';
/*
  Comments, part 3. Additive.
  - add_post_comment_mentions(): the mention notice now opens the comments of the post.
  - post_comment_counts(): comment counts for up to 200 posts, only for posts the caller can comment on.
*/
CREATE OR REPLACE FUNCTION public.add_post_comment_mentions(p_post_id uuid, p_body text, p_mentions uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      v_name || ' mentioned you in %s comments', 'Open the post to read them.',
      '/dashboard/publish/posts?post=' || p_post_id || '&comments=1');
  END LOOP;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.post_comment_counts(p_post_ids uuid[])
RETURNS TABLE (post_id uuid, count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF coalesce(cardinality(p_post_ids), 0) > 200 THEN RAISE EXCEPTION 'Ask for at most 200 posts'; END IF;
  RETURN QUERY
    SELECT i.id, (SELECT count(*) FROM public.post_comments c WHERE c.post_id = i.id)
    FROM (SELECT DISTINCT x AS id FROM unnest(coalesce(p_post_ids, '{}')) x WHERE x IS NOT NULL) i
    WHERE public.can_comment_on_post(i.id);
END $$;
REVOKE ALL ON FUNCTION public.post_comment_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_comment_counts(uuid[]) TO authenticated, service_role;
