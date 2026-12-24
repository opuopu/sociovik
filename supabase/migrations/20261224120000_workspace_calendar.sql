-- Calendar and the Scheduled / Published / Failed lists show the posts of the workspace, not only the reader's own.
-- Read only. Who may change a post is not touched: the access rules of publishing_posts still allow only the author.
--
-- Rows follow list_workspace_posts: the reader's own posts, plus the posts of teammates on accounts the reader can use
-- that have left the draft stage (a draft waiting for approval only for somebody who can approve).
-- Unlike that list, every active member may call it: a client without the publish option has view_calendar too.
-- Own posts come back whole, as the access rules already give them. Posts of others come back with a fixed set of fields.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.list_calendar_posts(
  p_workspace_id uuid, p_from timestamptz, p_to timestamptz, p_statuses text[], p_sort text, p_limit int, p_offset int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_sort text := coalesce(nullif(p_sort, ''), 'scheduled');
  v_approves boolean;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR p_workspace_id IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF v_sort NOT IN ('scheduled', 'newest') THEN
    RAISE EXCEPTION 'Unknown order';
  END IF;
  v_approves := public.has_workspace_permission(p_workspace_id, v_uid, 'approve_posts');

  WITH usable AS MATERIALIZED (
    SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v
  ), page AS MATERIALIZED (
    SELECT p.id, u.account_id AS seen_account,
      row_number() OVER (ORDER BY CASE WHEN v_sort = 'scheduled' THEN p.scheduled_at END ASC NULLS LAST,
                                  CASE WHEN v_sort = 'newest' THEN coalesce(p.published_at, p.created_at) END DESC, p.id) AS n
    FROM publishing_posts p
    LEFT JOIN usable u ON u.account_id = p.social_account_id
    WHERE ((p.user_id = v_uid AND (p.workspace_id = p_workspace_id OR p.workspace_id IS NULL))
        OR (p.workspace_id = p_workspace_id AND u.account_id IS NOT NULL
            AND (p.status NOT IN ('draft', 'cancelled') OR (p.status = 'draft' AND v_approves AND p.approval_status = 'pending'))))
      AND (coalesce(cardinality(p_statuses), 0) = 0 OR p.status = ANY (p_statuses))
      AND (p_from IS NULL OR p.scheduled_at >= p_from)
      AND (p_to IS NULL OR p.scheduled_at < p_to)
    ORDER BY n LIMIT greatest(1, least(coalesce(p_limit, 200), 500)) OFFSET greatest(0, coalesce(p_offset, 0))
  )
  SELECT coalesce(jsonb_agg(
    (CASE WHEN p.user_id = v_uid THEN to_jsonb(p)
     ELSE jsonb_build_object(
        'id', p.id, 'user_id', p.user_id, 'workspace_id', p.workspace_id, 'social_account_id', g.seen_account,
        'platform', p.platform, 'content_type', p.content_type, 'title', p.title, 'content', p.content,
        'media_urls', p.media_urls, 'link_url', p.link_url, 'hashtags', p.hashtags,
        'status', p.status, 'scheduled_at', p.scheduled_at, 'published_at', p.published_at, 'created_at', p.created_at,
        'external_permalink', nullif(p.external_permalink, ''), 'error_message', nullif(p.error_message, ''),
        'retry_count', p.retry_count, 'approval_status', p.approval_status, 'approval_note', p.approval_note)
     END) || jsonb_build_object(
        'is_mine', p.user_id = v_uid, 'author_name', nullif(up.full_name, ''),
        'account_name', coalesce(nullif(a.account_display_name, ''), a.account_username),
        'tag_ids', coalesce((SELECT jsonb_agg(l.tag_id) FROM post_tag_links l WHERE l.post_id = p.id), '[]'::jsonb))
    ORDER BY g.n), '[]'::jsonb)
  INTO v_result
  FROM page g
  JOIN publishing_posts p ON p.id = g.id
  LEFT JOIN users_profile up ON up.id = p.user_id
  LEFT JOIN social_accounts a ON a.id = g.seen_account;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.list_calendar_posts(uuid, timestamptz, timestamptz, text[], text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_calendar_posts(uuid, timestamptz, timestamptz, text[], text, int, int) TO authenticated, service_role;
