/*
  # Post options and saved captions (ADR-011)

  publishing_posts gets:
  - recurrence (jsonb, written by the user): {"freq":"daily|weekly|monthly","interval":1-99,"until":"YYYY-MM-DD" or ISO time,
    "count":2-1000,"timezone":"Area/City"}. until and count are optional. After a recurring post is published, the scheduler
    makes the next occurrence once through create_next_occurrence().
  - first_comment (text, up to 2200 characters, written by the user): posted right after publishing on Facebook, Instagram,
    YouTube and LinkedIn. A failed comment never fails the post. The outcome is in publish_extras.first_comment.
  - media_alt_texts (text[], written by the user): alt text per image, in the same order as media_urls.
  - video_thumbnail_url (text, https only, written by the user): custom cover of a video.
  - recurrence_parent_id, recurrence_index, recurrence_anchor_at, publish_extras: written only by the server.
    A unique index on recurrence_parent_id makes the next occurrence a single row under retries.

  saved_captions: saved captions and hashtag groups. Personal (workspace_id NULL, only the maker) or shared in a workspace
  (members with the publish right read and add; the maker, an admin or the owner changes or deletes).

  Idempotent. No existing row is changed.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- POST OPTIONS
-- ============================================================
CREATE OR REPLACE FUNCTION public.post_recurrence_valid(p_rule jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT p_rule IS NULL OR coalesce(
    jsonb_typeof(p_rule) = 'object'
    AND (p_rule - ARRAY['freq', 'interval', 'until', 'count', 'timezone']) = '{}'::jsonb
    AND p_rule->>'freq' IN ('daily', 'weekly', 'monthly')
    AND jsonb_typeof(p_rule->'interval') = 'number'
    AND (p_rule->>'interval') ~ '^[0-9]{1,2}$' AND (p_rule->>'interval')::int BETWEEN 1 AND 99
    AND (NOT p_rule ? 'until' OR (jsonb_typeof(p_rule->'until') = 'string'
      AND (p_rule->>'until') ~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2}))?$'))
    AND (NOT p_rule ? 'count' OR (jsonb_typeof(p_rule->'count') = 'number'
      AND (p_rule->>'count') ~ '^[0-9]{1,4}$' AND (p_rule->>'count')::int BETWEEN 2 AND 1000))
    AND (NOT p_rule ? 'timezone' OR (jsonb_typeof(p_rule->'timezone') = 'string' AND length(p_rule->>'timezone') BETWEEN 1 AND 64)), false);
$$;

CREATE OR REPLACE FUNCTION public.post_alt_texts_valid(p_texts text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT p_texts IS NULL OR (coalesce(cardinality(p_texts), 0) <= 20
    AND NOT EXISTS (SELECT 1 FROM unnest(p_texts) t WHERE length(t) > 1000));
$$;

ALTER TABLE public.publishing_posts
  ADD COLUMN IF NOT EXISTS recurrence jsonb,
  ADD COLUMN IF NOT EXISTS first_comment text,
  ADD COLUMN IF NOT EXISTS media_alt_texts text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS video_thumbnail_url text,
  ADD COLUMN IF NOT EXISTS recurrence_parent_id uuid REFERENCES public.publishing_posts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recurrence_index integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recurrence_anchor_at timestamptz,
  ADD COLUMN IF NOT EXISTS publish_extras jsonb NOT NULL DEFAULT '{}';

ALTER TABLE public.publishing_posts DROP CONSTRAINT IF EXISTS publishing_posts_recurrence_check;
ALTER TABLE public.publishing_posts ADD CONSTRAINT publishing_posts_recurrence_check CHECK (public.post_recurrence_valid(recurrence));
ALTER TABLE public.publishing_posts DROP CONSTRAINT IF EXISTS publishing_posts_first_comment_check;
ALTER TABLE public.publishing_posts ADD CONSTRAINT publishing_posts_first_comment_check
  CHECK (first_comment IS NULL OR length(first_comment) <= 2200);
ALTER TABLE public.publishing_posts DROP CONSTRAINT IF EXISTS publishing_posts_alt_texts_check;
ALTER TABLE public.publishing_posts ADD CONSTRAINT publishing_posts_alt_texts_check CHECK (public.post_alt_texts_valid(media_alt_texts));
ALTER TABLE public.publishing_posts DROP CONSTRAINT IF EXISTS publishing_posts_thumbnail_check;
ALTER TABLE public.publishing_posts ADD CONSTRAINT publishing_posts_thumbnail_check
  CHECK (video_thumbnail_url IS NULL OR (video_thumbnail_url ~ '^https://[^\s]+$' AND length(video_thumbnail_url) <= 2048));

CREATE UNIQUE INDEX IF NOT EXISTS publishing_posts_recurrence_parent_key
  ON public.publishing_posts (recurrence_parent_id) WHERE recurrence_parent_id IS NOT NULL;

-- The guard of ADR-007, with the new columns. The options count as content (a change resets approval and is refused
-- once published). The server columns are never written by a user.
CREATE OR REPLACE FUNCTION public.guard_publishing_post()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_sending boolean := coalesce(NEW.status IN ('scheduled', 'queued', 'publishing'), false);
  v_changed boolean := true;  -- something the approver decided on
  v_check boolean := true;    -- another workspace or account, or on its way out
  v_needs_approval boolean := public.needs_post_approval(NEW.workspace_id, NEW.user_id);
  v_refusal text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'published' OR NEW.approval_status IS DISTINCT FROM 'none'
       OR num_nonnulls(NEW.approval_note, NEW.approval_requested_at, NEW.reviewed_by, NEW.reviewed_at) > 0
       OR NEW.recurrence_parent_id IS NOT NULL OR NEW.recurrence_index IS DISTINCT FROM 0
       OR NEW.recurrence_anchor_at IS NOT NULL OR NEW.publish_extras IS DISTINCT FROM '{}'::jsonb THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
  ELSE
    v_changed := (NEW.content, NEW.title, NEW.media_urls, NEW.link_url, NEW.hashtags, NEW.content_type, NEW.metadata,
                  NEW.social_account_id, NEW.platform, NEW.scheduled_at, NEW.workspace_id,
                  NEW.recurrence, NEW.first_comment, NEW.media_alt_texts, NEW.video_thumbnail_url)
      IS DISTINCT FROM (OLD.content, OLD.title, OLD.media_urls, OLD.link_url, OLD.hashtags, OLD.content_type, OLD.metadata,
                  OLD.social_account_id, OLD.platform, OLD.scheduled_at, OLD.workspace_id,
                  OLD.recurrence, OLD.first_comment, OLD.media_alt_texts, OLD.video_thumbnail_url);
    IF (NEW.id, NEW.user_id, NEW.approval_status, NEW.approval_note, NEW.approval_requested_at, NEW.reviewed_by, NEW.reviewed_at,
        NEW.published_at, NEW.external_post_id, NEW.external_permalink, NEW.platform_response,
        NEW.recurrence_parent_id, NEW.recurrence_index, NEW.recurrence_anchor_at, NEW.publish_extras)
       IS DISTINCT FROM (OLD.id, OLD.user_id, OLD.approval_status, OLD.approval_note, OLD.approval_requested_at, OLD.reviewed_by, OLD.reviewed_at,
        OLD.published_at, OLD.external_post_id, OLD.external_permalink, OLD.platform_response,
        OLD.recurrence_parent_id, OLD.recurrence_index, OLD.recurrence_anchor_at, OLD.publish_extras)
       OR (OLD.workspace_id IS NOT NULL AND NEW.workspace_id IS DISTINCT FROM OLD.workspace_id)
       OR (NEW.status IS NOT DISTINCT FROM 'published') <> (OLD.status IS NOT DISTINCT FROM 'published')
       OR (OLD.status = 'published' AND v_changed) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;

    IF v_changed AND OLD.approval_status IN ('pending', 'approved') THEN
      NEW.approval_status := 'none';
      NEW.approval_note := NULL;
      NEW.approval_requested_at := NULL;
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
    END IF;
    IF v_changed AND v_sending AND v_needs_approval AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
      NEW.status := 'draft';
      v_sending := false;
    END IF;
    v_check := (NEW.workspace_id, NEW.social_account_id) IS DISTINCT FROM (OLD.workspace_id, OLD.social_account_id)
      OR (v_sending AND (v_changed OR NEW.status IS DISTINCT FROM OLD.status));
  END IF;

  -- Cancelling, or changing the text of a draft, stays possible after access has ended.
  IF v_check THEN
    v_refusal := public.post_target_refusal(NEW.user_id, NEW.workspace_id, NEW.social_account_id);
    IF v_refusal IS NOT NULL THEN
      RAISE EXCEPTION '%', v_refusal;
    END IF;
    IF v_sending AND v_needs_approval AND NEW.approval_status <> 'approved' THEN
      RAISE EXCEPTION 'This post needs approval first';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Makes the next occurrence of a published recurring post. The date comes from the scheduler (post_options.ts).
-- Returns the id of the next occurrence (also when it already exists), or NULL when the series ends here.
-- An approval of the series carries over. A post whose account can no longer be used ends the series.
CREATE OR REPLACE FUNCTION public.create_next_occurrence(p_post_id uuid, p_index integer, p_scheduled_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  p publishing_posts;
  v_id uuid;
BEGIN
  SELECT * INTO p FROM publishing_posts WHERE id = p_post_id FOR UPDATE;
  IF NOT FOUND OR p.status IS DISTINCT FROM 'published' OR p.recurrence IS NULL THEN RETURN NULL; END IF;

  SELECT id INTO v_id FROM publishing_posts WHERE recurrence_parent_id = p_post_id;
  IF FOUND THEN RETURN v_id; END IF;

  IF p_index IS NULL OR p_index <= p.recurrence_index OR p_scheduled_at IS NULL OR p_scheduled_at <= now()
     OR p_scheduled_at > now() + interval '10 years'
     OR (p.recurrence ? 'count' AND p_index >= (p.recurrence->>'count')::int) THEN
    RETURN NULL;
  END IF;
  IF public.post_target_refusal(p.user_id, p.workspace_id, p.social_account_id) IS NOT NULL THEN RETURN NULL; END IF;

  INSERT INTO publishing_posts (user_id, brand_id, social_account_id, workspace_id, title, content, media_urls, link_url, hashtags,
    platform, content_type, metadata, status, scheduled_at, approval_status, approval_note, approval_requested_at, reviewed_by, reviewed_at,
    recurrence, first_comment, media_alt_texts, video_thumbnail_url, recurrence_parent_id, recurrence_index, recurrence_anchor_at)
  VALUES (p.user_id, p.brand_id, p.social_account_id, p.workspace_id, p.title, p.content, p.media_urls, p.link_url, p.hashtags,
    p.platform, p.content_type, coalesce(p.metadata, '{}'::jsonb) - 'publish_now_at' - 'publish_now_final_at', 'scheduled', p_scheduled_at,
    CASE WHEN p.approval_status = 'approved' THEN 'approved' ELSE 'none' END,
    CASE WHEN p.approval_status = 'approved' THEN p.approval_note END,
    CASE WHEN p.approval_status = 'approved' THEN p.approval_requested_at END,
    CASE WHEN p.approval_status = 'approved' THEN p.reviewed_by END,
    CASE WHEN p.approval_status = 'approved' THEN p.reviewed_at END,
    p.recurrence, p.first_comment, p.media_alt_texts, p.video_thumbnail_url, p.id, p_index,
    coalesce(p.recurrence_anchor_at, p.scheduled_at, p.published_at))
  ON CONFLICT (recurrence_parent_id) WHERE recurrence_parent_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM publishing_posts WHERE recurrence_parent_id = p_post_id;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_next_occurrence(uuid, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_next_occurrence(uuid, integer, timestamptz) TO service_role;

-- ============================================================
-- SAVED CAPTIONS AND HASHTAG GROUPS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.saved_captions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('caption', 'hashtag_group')),
  name text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_captions_workspace_idx ON public.saved_captions (workspace_id, kind);
CREATE INDEX IF NOT EXISTS saved_captions_user_idx ON public.saved_captions (user_id, kind);

CREATE OR REPLACE FUNCTION public.check_saved_caption()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  IF length(NEW.name) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter a name of at most 100 characters'; END IF;
  IF length(btrim(NEW.text)) = 0 OR length(NEW.text) > 5000 THEN RAISE EXCEPTION 'Enter a text of at most 5000 characters'; END IF;
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM saved_captions s
      WHERE s.workspace_id IS NOT DISTINCT FROM NEW.workspace_id AND (NEW.workspace_id IS NOT NULL OR s.user_id = NEW.user_id)) >= 500 THEN
    RAISE EXCEPTION 'There are 500 saved items here. Delete one first';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_saved_caption_trg BEFORE INSERT OR UPDATE ON public.saved_captions
  FOR EACH ROW EXECUTE FUNCTION public.check_saved_caption();

ALTER TABLE public.saved_captions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sc_select ON public.saved_captions;
DROP POLICY IF EXISTS sc_insert ON public.saved_captions;
DROP POLICY IF EXISTS sc_update ON public.saved_captions;
DROP POLICY IF EXISTS sc_delete ON public.saved_captions;
CREATE POLICY sc_select ON public.saved_captions FOR SELECT TO authenticated
  USING ((workspace_id IS NULL AND user_id = auth.uid()) OR workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY sc_insert ON public.saved_captions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND (workspace_id IS NULL OR workspace_id IN (SELECT public.my_workspaces('publish'))));
CREATE POLICY sc_update ON public.saved_captions FOR UPDATE TO authenticated
  USING ((workspace_id IS NULL AND user_id = auth.uid())
    OR (workspace_id IN (SELECT public.my_workspaces('publish'))
      AND (user_id = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
        OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid()))));
CREATE POLICY sc_delete ON public.saved_captions FOR DELETE TO authenticated
  USING ((workspace_id IS NULL AND user_id = auth.uid())
    OR (workspace_id IN (SELECT public.my_workspaces('publish'))
      AND (user_id = auth.uid() OR public.get_workspace_role(workspace_id) = 'admin'
        OR EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid()))));
REVOKE ALL ON public.saved_captions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.saved_captions TO authenticated;
GRANT INSERT (workspace_id, user_id, kind, name, text) ON public.saved_captions TO authenticated;
GRANT UPDATE (kind, name, text) ON public.saved_captions TO authenticated;
GRANT ALL ON public.saved_captions TO service_role;
