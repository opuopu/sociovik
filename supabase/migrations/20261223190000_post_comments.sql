SET LOCAL lock_timeout = '5s';
/*
  Internal team comments on a post (ADR-025, task T-442). Additive.
  - One table, no direct access: every read and write goes through a function.
  - Who may read and write: active members of the post's workspace, except the client role, who may
    use the post's account (ADR-007) or wrote the post. A post without a workspace: only its author.
  - Delete: the author of the comment, owner and admin.
*/
CREATE TABLE IF NOT EXISTS public.post_comments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      uuid NOT NULL REFERENCES public.publishing_posts(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body         text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS post_comments_post_idx ON public.post_comments (post_id, created_at);
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.post_comments FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_comment_on_post(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((
    SELECT auth.uid() IS NOT NULL AND p.workspace_id IS NOT NULL AND (
      p.user_id = auth.uid()
      OR (coalesce(public.workspace_role(p.workspace_id, auth.uid()), 'client') <> 'client'
          AND (p.social_account_id IS NULL OR public.can_view_account(p.social_account_id)))
    ) AND (p.user_id <> auth.uid() OR public.workspace_role(p.workspace_id, auth.uid()) IS NOT NULL)
    FROM public.publishing_posts p WHERE p.id = p_post_id
  ), false);
$$;
REVOKE ALL ON FUNCTION public.can_comment_on_post(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_comment_on_post(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_post_comments(p_post_id uuid)
RETURNS TABLE (id uuid, user_id uuid, author_name text, body text, created_at timestamptz, mine boolean, can_delete boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.can_comment_on_post(p_post_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
    SELECT c.id, c.user_id, coalesce(nullif(btrim(u.full_name), ''), 'Team member'), c.body, c.created_at,
           c.user_id = auth.uid(),
           c.user_id = auth.uid() OR coalesce(public.workspace_role(c.workspace_id, auth.uid()) IN ('owner', 'admin'), false)
    FROM public.post_comments c LEFT JOIN public.users_profile u ON u.id = c.user_id
    WHERE c.post_id = p_post_id
    ORDER BY c.created_at, c.id
    LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION public.list_post_comments(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_post_comments(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.add_post_comment(p_post_id uuid, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid; v_id uuid;
BEGIN
  IF NOT public.can_comment_on_post(p_post_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_body IS NULL OR char_length(btrim(p_body)) = 0 OR char_length(btrim(p_body)) > 2000 THEN
    RAISE EXCEPTION 'A comment needs 1 to 2000 characters';
  END IF;
  SELECT workspace_id INTO v_ws FROM public.publishing_posts WHERE id = p_post_id;
  INSERT INTO public.post_comments (post_id, workspace_id, user_id, body)
  VALUES (p_post_id, v_ws, auth.uid(), btrim(p_body)) RETURNING post_comments.id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.add_post_comment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_post_comment(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_post_comment(p_comment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.post_comments%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.post_comments WHERE id = p_comment_id;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_comment_on_post(c.post_id)
     OR NOT (c.user_id = auth.uid() OR coalesce(public.workspace_role(c.workspace_id, auth.uid()) IN ('owner', 'admin'), false)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  DELETE FROM public.post_comments WHERE id = p_comment_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_post_comment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_post_comment(uuid) TO authenticated, service_role;
