-- Client approval links for real posts.
-- A link holds one or more posts (publishing_posts) that wait for approval. The person with the link reads them
-- signed out and approves, rejects or asks for changes. The answer is applied to the post by the same rules as a
-- review in the app (review_post), with the rights of the person who made the link.
--   * The token is random (32 bytes), shown once to its maker, and only its SHA-256 is stored.
--   * A link ends on expires_at, belongs to one workspace, and shows only its own posts.
--   * Old links (typed title and notes, plain share_token) stay readable; nothing new is made that way.

-- ============================================================
-- TABLES
-- ============================================================
ALTER TABLE public.collab_approvals
  ADD COLUMN IF NOT EXISTS token_hash text,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS collab_approvals_token_hash_key
  ON public.collab_approvals (token_hash) WHERE token_hash IS NOT NULL;
-- token_hash is never granted: it is read only inside the functions below.
GRANT SELECT (expires_at) ON public.collab_approvals TO authenticated;

CREATE TABLE IF NOT EXISTS public.approval_link_posts (
  approval_id  uuid NOT NULL REFERENCES public.collab_approvals(id) ON DELETE CASCADE,
  post_id      uuid NOT NULL REFERENCES public.publishing_posts(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  decision     text CHECK (decision IN ('approved', 'rejected', 'changes_requested')),
  note         text,
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (approval_id, post_id)
);
CREATE INDEX IF NOT EXISTS approval_link_posts_post_idx ON public.approval_link_posts (post_id);
ALTER TABLE public.approval_link_posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.approval_link_posts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.approval_link_posts TO authenticated;
-- Read by the people who approve posts in the workspace. Rows are written only by the functions below.
DROP POLICY IF EXISTS alp_sel ON public.approval_link_posts;
CREATE POLICY alp_sel ON public.approval_link_posts FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('approve_posts')));

-- ============================================================
-- ONE SET OF REVIEW RULES
-- ============================================================
-- The body of review_post, with the reviewer passed in. Not callable by clients.
CREATE OR REPLACE FUNCTION public.review_post_as(p_actor uuid, p_post_id uuid, p_decision text, p_note text, p_requested_at timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := p_actor;
  v_post publishing_posts%ROWTYPE;
  v_refusal text;
BEGIN
  -- The rights are checked before the lock, so an outsider cannot hold up a post.
  SELECT * INTO v_post FROM publishing_posts p WHERE p.id = p_post_id;
  IF NOT FOUND OR v_uid IS NULL OR NOT public.can_review_post(v_uid, v_post.workspace_id, v_post.user_id, v_post.social_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF coalesce(p_decision, '') NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Choose approved or rejected';
  END IF;
  SELECT * INTO v_post FROM publishing_posts p WHERE p.id = p_post_id FOR UPDATE;
  IF NOT FOUND OR p_requested_at IS NULL OR p_requested_at IS DISTINCT FROM v_post.approval_requested_at THEN
    RAISE EXCEPTION 'This post was changed. Read it again.';
  END IF;
  IF v_post.approval_status <> 'pending' OR v_post.status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'This post is not waiting for approval';
  END IF;
  -- The author may have moved it to another account between the two reads.
  IF NOT public.can_review_post(v_uid, v_post.workspace_id, v_post.user_id, v_post.social_account_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF p_decision = 'approved' THEN
    v_refusal := CASE WHEN v_post.social_account_id IS NULL THEN 'You cannot post to this account'
      ELSE public.post_target_refusal(v_post.user_id, v_post.workspace_id, v_post.social_account_id) END;
    IF v_refusal IS NOT NULL THEN
      RAISE EXCEPTION '%', v_refusal;
    END IF;
  END IF;

  UPDATE publishing_posts p
  SET approval_status = p_decision, approval_note = nullif(left(btrim(p_note), 1000), ''), reviewed_by = v_uid, reviewed_at = now(),
      status = CASE WHEN p_decision = 'approved' THEN 'scheduled' ELSE 'draft' END,
      scheduled_at = CASE WHEN p_decision = 'approved' THEN greatest(p.scheduled_at, now()) ELSE p.scheduled_at END
  WHERE p.id = p_post_id
  RETURNING p.status INTO v_post.status;
  RETURN v_post.status;
END;
$$;
REVOKE ALL ON FUNCTION public.review_post_as(uuid, uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_post_as(uuid, uuid, text, text, timestamptz) TO service_role;

-- Same behaviour as before: the signed-in user is the reviewer.
CREATE OR REPLACE FUNCTION public.review_post(p_post_id uuid, p_decision text, p_note text, p_requested_at timestamptz)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.review_post_as(auth.uid(), p_post_id, p_decision, p_note, p_requested_at);
$$;

-- ============================================================
-- TOKEN AND RATE LIMIT
-- ============================================================
CREATE OR REPLACE FUNCTION public.approval_token_hash(p_token text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Per caller address before the link is looked up, so guessing tokens is slowed and leaves no row per guess.
CREATE OR REPLACE FUNCTION public.approval_link_guard_caller(p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ip text;
BEGIN
  BEGIN
    v_ip := nullif(btrim(split_part(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ',', 1)), '');
  EXCEPTION WHEN OTHERS THEN v_ip := NULL;
  END;
  IF v_ip IS NULL THEN RETURN; END IF; -- no address to count by: the per-link limit still applies
  IF coalesce((public.check_rate_limit('approval_link_ip:' || left(v_ip, 64), 'approval_link_' || p_kind,
       CASE p_kind WHEN 'read' THEN 60 ELSE 30 END, 60) ->> 'allowed')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Too many requests. Try again in a minute.' USING ERRCODE = '54000';
  END IF;
END $$;

-- Per link, once the link is known to exist.
CREATE OR REPLACE FUNCTION public.approval_link_guard_link(p_approval_id uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF coalesce((public.check_rate_limit('approval_link:' || p_approval_id::text, 'approval_link_' || p_kind,
       CASE p_kind WHEN 'read' THEN 300 ELSE 120 END, 3600) ->> 'allowed')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Too many requests for this link. Try again later.' USING ERRCODE = '54000';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.approval_token_hash(text), public.approval_link_guard_caller(text),
  public.approval_link_guard_link(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approval_token_hash(text), public.approval_link_guard_caller(text),
  public.approval_link_guard_link(uuid, text) TO service_role;

-- ============================================================
-- MAKING, RENEWING AND TURNING OFF A LINK (signed-in team)
-- ============================================================
-- The maker must be owner, admin or manager and must be allowed to review every chosen post.
CREATE OR REPLACE FUNCTION public.create_post_approval_link(p_workspace_id uuid, p_post_ids uuid[], p_title text DEFAULT NULL,
  p_notes text DEFAULT NULL, p_due_date timestamptz DEFAULT NULL, p_expires_days int DEFAULT 14)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[];
  v_ok int;
  v_id uuid := gen_random_uuid();
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires timestamptz := now() + make_interval(days => greatest(1, least(coalesce(p_expires_days, 14), 90)));
BEGIN
  IF v_uid IS NULL OR coalesce(public.workspace_role(p_workspace_id, v_uid), '') NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'Only an admin or manager can make a client link' USING ERRCODE = '42501';
  END IF;
  v_ids := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_post_ids, '{}'::uuid[])) x WHERE x IS NOT NULL);
  IF coalesce(cardinality(v_ids), 0) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Choose 1 to 50 posts';
  END IF;
  SELECT count(*) INTO v_ok FROM publishing_posts p
  WHERE p.id = ANY (v_ids) AND p.workspace_id = p_workspace_id AND p.status = 'draft' AND p.approval_status = 'pending'
    AND public.can_review_post(v_uid, p.workspace_id, p.user_id, p.social_account_id);
  IF v_ok <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Some of these posts are not waiting for approval, or you cannot review them' USING ERRCODE = '42501';
  END IF;
  IF coalesce((public.check_rate_limit('approval_link_new:' || v_uid::text, 'approval_link_new', 60, 3600) ->> 'allowed')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Too many links made. Try again later.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO collab_approvals (id, workspace_id, entity_type, entity_id, entity_title, status, requested_by,
    share_token, token_hash, notes, due_date, expires_at)
  VALUES (v_id, p_workspace_id, 'posts', v_id::text,
    coalesce(nullif(left(btrim(p_title), 200), ''), cardinality(v_ids) || CASE WHEN cardinality(v_ids) = 1 THEN ' post' ELSE ' posts' END || ' for review'),
    'pending', v_uid, NULL, public.approval_token_hash(v_token), nullif(left(btrim(p_notes), 2000), ''), p_due_date, v_expires);
  INSERT INTO approval_link_posts (approval_id, post_id, workspace_id)
  SELECT v_id, x, p_workspace_id FROM unnest(v_ids) x;

  INSERT INTO collab_activity (workspace_id, user_id, action, entity_type, entity_id, entity_title, metadata)
  VALUES (p_workspace_id, v_uid, 'created', 'approval', v_id::text, cardinality(v_ids) || ' posts sent by client link',
    jsonb_build_object('via', 'client_link', 'posts', cardinality(v_ids)));
  RETURN jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
END $$;

-- A new token for the same posts. The old link stops working. Only the maker: the link acts with the maker's rights.
CREATE OR REPLACE FUNCTION public.renew_post_approval_link(p_approval_id uuid, p_expires_days int DEFAULT 14)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_link collab_approvals%ROWTYPE;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires timestamptz := now() + make_interval(days => greatest(1, least(coalesce(p_expires_days, 14), 90)));
BEGIN
  SELECT * INTO v_link FROM collab_approvals WHERE id = p_approval_id AND entity_type = 'posts';
  IF NOT FOUND OR v_uid IS NULL OR v_link.requested_by <> v_uid
     OR coalesce(public.workspace_role(v_link.workspace_id, v_uid), '') NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'Only the person who made this link can renew it' USING ERRCODE = '42501';
  END IF;
  IF coalesce((public.check_rate_limit('approval_link_new:' || v_uid::text, 'approval_link_new', 60, 3600) ->> 'allowed')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Too many links made. Try again later.' USING ERRCODE = '54000';
  END IF;
  UPDATE collab_approvals SET token_hash = public.approval_token_hash(v_token), expires_at = v_expires, updated_at = now()
  WHERE id = p_approval_id;
  RETURN jsonb_build_object('id', p_approval_id, 'token', v_token, 'expires_at', v_expires);
END $$;

-- Turns the link off. The maker, the owner or an admin.
CREATE OR REPLACE FUNCTION public.revoke_post_approval_link(p_approval_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_link collab_approvals%ROWTYPE;
BEGIN
  SELECT * INTO v_link FROM collab_approvals WHERE id = p_approval_id AND entity_type = 'posts';
  IF NOT FOUND OR v_uid IS NULL OR NOT (
       (v_link.requested_by = v_uid AND public.workspace_role(v_link.workspace_id, v_uid) IS NOT NULL)
       OR coalesce(public.workspace_role(v_link.workspace_id, v_uid), '') IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE collab_approvals SET token_hash = NULL, expires_at = now(), updated_at = now() WHERE id = p_approval_id;
END $$;

-- ============================================================
-- THE PUBLIC PAGE
-- ============================================================
-- Returns the link with its own posts only. An old typed-text link is returned as kind 'text', read only.
CREATE OR REPLACE FUNCTION public.get_approval_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_link collab_approvals%ROWTYPE; v_posts jsonb;
BEGIN
  IF p_token IS NULL OR length(p_token) NOT BETWEEN 16 AND 200 THEN RETURN NULL; END IF;
  PERFORM public.approval_link_guard_caller('read');
  SELECT * INTO v_link FROM collab_approvals WHERE token_hash = public.approval_token_hash(p_token);
  IF NOT FOUND THEN
    RETURN (SELECT jsonb_build_object('kind', 'text', 'entity_type', c.entity_type, 'entity_title', c.entity_title, 'status', c.status,
        'notes', c.notes, 'reviewer_notes', c.reviewer_notes, 'due_date', c.due_date, 'created_at', c.created_at)
      FROM collab_approvals c WHERE c.share_token = p_token AND c.token_hash IS NULL AND c.entity_type <> 'posts');
  END IF;
  PERFORM public.approval_link_guard_link(v_link.id, 'read');
  IF v_link.expires_at IS NULL OR v_link.expires_at <= now() THEN
    RETURN jsonb_build_object('kind', 'posts', 'expired', true);
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id,
      'platform', public.platform_label(p.platform),
      'account_name', coalesce(nullif(a.account_display_name, ''), a.account_username),
      'title', p.title, 'content', p.content, 'media_urls', coalesce(to_jsonb(p.media_urls), '[]'::jsonb), 'link_url', p.link_url,
      'scheduled_at', p.scheduled_at, 'requested_at', p.approval_requested_at,
      -- waiting: can be answered here. answered: answered through this link. closed: decided or changed elsewhere.
      'state', CASE WHEN i.decision IS NOT NULL THEN 'answered'
                    WHEN p.status = 'draft' AND p.approval_status = 'pending' THEN 'waiting' ELSE 'closed' END,
      'decision', i.decision, 'note', i.note, 'decided_at', i.decided_at)
    ORDER BY p.scheduled_at NULLS LAST, p.id), '[]'::jsonb)
  INTO v_posts
  FROM approval_link_posts i
  JOIN publishing_posts p ON p.id = i.post_id AND p.workspace_id = v_link.workspace_id
  LEFT JOIN social_accounts a ON a.id = p.social_account_id
  WHERE i.approval_id = v_link.id;

  RETURN jsonb_build_object('kind', 'posts', 'expired', false, 'title', v_link.entity_title, 'notes', v_link.notes,
    'status', v_link.status, 'due_date', v_link.due_date, 'expires_at', v_link.expires_at, 'created_at', v_link.created_at,
    'workspace_name', (SELECT w.name FROM workspaces w WHERE w.id = v_link.workspace_id), 'posts', v_posts);
END $$;

-- One answer for one post of the link. p_requested_at is the version the reviewer read (posts[].requested_at).
-- Returns {post_status, link_status}, or {error} when the answer is refused. A refusal is returned, not raised,
-- so the rate-limit count of a failed try is kept.
CREATE OR REPLACE FUNCTION public.respond_approval_link(p_token text, p_post_id uuid, p_decision text, p_note text, p_requested_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_link collab_approvals%ROWTYPE;
  v_item approval_link_posts%ROWTYPE;
  v_post publishing_posts%ROWTYPE;
  v_actor uuid;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 900), '');
  v_post_status text;
  v_link_status text;
BEGIN
  IF p_token IS NULL OR length(p_token) NOT BETWEEN 32 AND 200 THEN
    RETURN jsonb_build_object('error', 'This link is not valid or has expired');
  END IF;
  PERFORM public.approval_link_guard_caller('answer');
  SELECT * INTO v_link FROM collab_approvals WHERE token_hash = public.approval_token_hash(p_token);
  IF NOT FOUND OR v_link.entity_type <> 'posts' OR v_link.expires_at IS NULL OR v_link.expires_at <= now() THEN
    RETURN jsonb_build_object('error', 'This link is not valid or has expired');
  END IF;
  PERFORM public.approval_link_guard_link(v_link.id, 'answer');

  BEGIN
    IF coalesce(p_decision, '') NOT IN ('approved', 'rejected', 'changes_requested') THEN
      RAISE EXCEPTION 'Choose approve, reject or request changes';
    END IF;
    IF p_decision <> 'approved' AND v_note IS NULL THEN
      RAISE EXCEPTION 'Add a note so the author knows what to change';
    END IF;

    -- The row lock makes it one answer per post per link, also for two clicks at the same moment.
    SELECT * INTO v_item FROM approval_link_posts i WHERE i.approval_id = v_link.id AND i.post_id = p_post_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This post is not part of this link';
    END IF;
    IF v_item.decision IS NOT NULL THEN
      RAISE EXCEPTION 'This post was already answered';
    END IF;
    SELECT * INTO v_post FROM publishing_posts p WHERE p.id = p_post_id;
    IF NOT FOUND OR v_post.workspace_id IS DISTINCT FROM v_link.workspace_id THEN
      RAISE EXCEPTION 'This post is not part of this link';
    END IF;

    -- A signed-in member of the workspace answers with their own rights (an author cannot approve their own post
    -- by opening the link). Everybody else answers with the rights of the person who made the link.
    v_actor := CASE WHEN v_uid IS NOT NULL AND public.workspace_role(v_link.workspace_id, v_uid) IS NOT NULL
                    THEN v_uid ELSE v_link.requested_by END;
    v_post_status := public.review_post_as(v_actor, p_post_id,
      CASE WHEN p_decision = 'approved' THEN 'approved' ELSE 'rejected' END,
      CASE p_decision WHEN 'approved' THEN concat_ws(': ', 'Approved through the client link', v_note)
                      WHEN 'rejected' THEN 'Rejected through the client link: ' || v_note
                      ELSE 'Changes requested through the client link: ' || v_note END,
      p_requested_at);

    UPDATE approval_link_posts SET decision = p_decision, note = v_note, decided_at = now()
    WHERE approval_id = v_link.id AND post_id = p_post_id;

    INSERT INTO collab_activity (workspace_id, user_id, action, entity_type, entity_id, entity_title, metadata)
    VALUES (v_link.workspace_id, CASE WHEN v_actor = v_uid THEN v_uid END, p_decision, 'post', p_post_id::text,
      left(coalesce(nullif(v_post.title, ''), v_post.content, 'Post'), 120),
      jsonb_build_object('via', 'client_link', 'approval_id', v_link.id, 'note', v_note));

    -- The link is answered when none of its posts still waits.
    SELECT CASE
        WHEN bool_or(i.decision IS NULL AND p.status = 'draft' AND p.approval_status = 'pending') THEN 'pending'
        WHEN bool_or(i.decision = 'rejected') THEN 'rejected'
        WHEN bool_or(i.decision = 'changes_requested') THEN 'changes_requested'
        ELSE 'approved' END
    INTO v_link_status
    FROM approval_link_posts i JOIN publishing_posts p ON p.id = i.post_id WHERE i.approval_id = v_link.id;
    UPDATE collab_approvals SET status = v_link_status, updated_at = now()
    WHERE id = v_link.id AND status IS DISTINCT FROM v_link_status;

    RETURN jsonb_build_object('post_status', v_post_status, 'link_status', v_link_status);
  EXCEPTION WHEN raise_exception OR insufficient_privilege THEN
    -- Everything of this answer is undone; only the reason goes back.
    RETURN jsonb_build_object('error', SQLERRM);
  END;
END $$;

REVOKE ALL ON FUNCTION public.create_post_approval_link(uuid, uuid[], text, text, timestamptz, int),
  public.renew_post_approval_link(uuid, int), public.revoke_post_approval_link(uuid),
  public.get_approval_link(text), public.respond_approval_link(text, uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_post_approval_link(uuid, uuid[], text, text, timestamptz, int),
  public.renew_post_approval_link(uuid, int), public.revoke_post_approval_link(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_approval_link(text), public.respond_approval_link(text, uuid, text, text, timestamptz)
  TO anon, authenticated, service_role;

-- The old typed-text answer never reaches a post link (those have no share_token), and stays as it was.
