/*
  Queue templates (ADR-018, task T-439).

  - queue_templates: a name and a weekly grid of times per workspace. One default per workspace.
  - queue_template_slots: weekday (1 = Monday ... 7 = Sunday) and a local time.
  - queue_template_accounts: an account uses at most one template.
  - Existing post_queues are copied as templates (same id). post_queues and post_queue_items stay untouched.
  - next_queue_slots: the next free slots of an account in the workspace time zone (DST safe).
  - mark_posts_queued / requeue_account_posts: mark queued posts, and the explicit "requeue" that moves them.
  Members change data only through the functions. Additive and safe to run on live data. Not applied by this task.
*/
SET LOCAL lock_timeout = '5s';

-- ============================================================
-- TABLES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.queue_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS queue_templates_one_default ON public.queue_templates (workspace_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS queue_templates_name_key ON public.queue_templates (workspace_id, lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.queue_template_slots (
  template_id uuid NOT NULL REFERENCES public.queue_templates(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  slot_time time NOT NULL,
  PRIMARY KEY (template_id, weekday, slot_time)
);

CREATE TABLE IF NOT EXISTS public.queue_template_accounts (
  account_id uuid PRIMARY KEY REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.queue_templates(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS queue_template_accounts_template ON public.queue_template_accounts (template_id);

ALTER TABLE public.publishing_posts
  ADD COLUMN IF NOT EXISTS queue_template_id uuid REFERENCES public.queue_templates(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS publishing_posts_account_slot
  ON public.publishing_posts (social_account_id, scheduled_at) WHERE status IN ('scheduled', 'draft', 'publishing');

-- ============================================================
-- READ ACCESS (writes only through the functions below)
-- ============================================================
ALTER TABLE public.queue_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_template_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_template_accounts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_workspace_member_self(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.workspace_role(p_workspace_id, auth.uid()) IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.is_workspace_member_self(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_member_self(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS qt_select ON public.queue_templates;
CREATE POLICY qt_select ON public.queue_templates FOR SELECT TO authenticated
  USING (public.is_workspace_member_self(workspace_id));
DROP POLICY IF EXISTS qts_select ON public.queue_template_slots;
CREATE POLICY qts_select ON public.queue_template_slots FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.queue_templates t WHERE t.id = template_id AND public.is_workspace_member_self(t.workspace_id)));
-- Policy helper: may the caller view this account? (can_use_account itself is server only.)
CREATE OR REPLACE FUNCTION public.can_view_account_self(p_account_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.can_use_account(auth.uid(), p_account_id, 'view');
$$;
REVOKE EXECUTE ON FUNCTION public.can_view_account_self(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_account_self(uuid) TO authenticated, service_role;
-- A member sees only the assignments of accounts that the member may view.
DROP POLICY IF EXISTS qta_select ON public.queue_template_accounts;
CREATE POLICY qta_select ON public.queue_template_accounts FOR SELECT TO authenticated
  USING (public.can_view_account_self(account_id));

REVOKE ALL ON public.queue_templates, public.queue_template_slots, public.queue_template_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.queue_templates, public.queue_template_slots, public.queue_template_accounts TO authenticated;
GRANT ALL ON public.queue_templates, public.queue_template_slots, public.queue_template_accounts TO service_role;

-- ============================================================
-- COPY EXISTING NAMED QUEUES (same id; the first one of each workspace becomes the default)
-- ============================================================
INSERT INTO public.queue_templates (id, workspace_id, name, is_default, created_by, created_at)
SELECT q.id, q.workspace_id,
       left(btrim(q.name), 60) || CASE WHEN row_number() OVER (PARTITION BY q.workspace_id, lower(btrim(q.name)) ORDER BY q.created_at, q.id) > 1
         THEN ' ' || row_number() OVER (PARTITION BY q.workspace_id, lower(btrim(q.name)) ORDER BY q.created_at, q.id) ELSE '' END,
       row_number() OVER (PARTITION BY q.workspace_id ORDER BY q.created_at, q.id) = 1
         AND NOT EXISTS (SELECT 1 FROM public.queue_templates d WHERE d.workspace_id = q.workspace_id AND d.is_default),
       q.created_by, q.created_at
FROM public.post_queues q
WHERE btrim(q.name) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO public.queue_template_slots (template_id, weekday, slot_time)
SELECT DISTINCT q.id,
       CASE lower(e->>'day') WHEN 'mon' THEN 1 WHEN 'tue' THEN 2 WHEN 'wed' THEN 3 WHEN 'thu' THEN 4 WHEN 'fri' THEN 5 WHEN 'sat' THEN 6 WHEN 'sun' THEN 7 END,
       (e->>'time')::time
FROM public.post_queues q
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(q.schedule_times) = 'array' THEN q.schedule_times ELSE '[]'::jsonb END) e
WHERE EXISTS (SELECT 1 FROM public.queue_templates t WHERE t.id = q.id)
  AND lower(e->>'day') IN ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')
  AND (e->>'time') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
ON CONFLICT DO NOTHING;

-- ============================================================
-- RULES
-- ============================================================
-- Who may change templates: owner, admin and manager of the workspace.
CREATE OR REPLACE FUNCTION public.can_manage_queue_templates(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.workspace_role(p_workspace_id, p_user_id) IN ('owner', 'admin', 'master_admin', 'manager'), false);
$$;

-- The template an account uses: its own assignment, else the workspace default. NULL when there is none.
CREATE OR REPLACE FUNCTION public.account_queue_template(p_account_id uuid, p_workspace_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    (SELECT t.id FROM queue_template_accounts x JOIN queue_templates t ON t.id = x.template_id
     WHERE x.account_id = p_account_id AND t.workspace_id = p_workspace_id),
    (SELECT t.id FROM queue_templates t WHERE t.workspace_id = p_workspace_id AND t.is_default));
$$;

-- Internal: next free slots. p_ignore_queued = true does not count posts that were queued by a template
-- (used by requeue, which moves them). Slots are local times of the workspace time zone turned into instants:
-- a time inside a spring-forward gap moves to the first minute after the gap, a time that happens twice
-- uses the first one, and equal instants count once.
CREATE OR REPLACE FUNCTION public.queue_slots_internal(
  p_account_id uuid, p_workspace_id uuid, p_count integer, p_after timestamptz, p_ignore_queued boolean)
RETURNS SETOF timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_tpl uuid; v_tz text; v_day0 date;
BEGIN
  v_tpl := public.account_queue_template(p_account_id, p_workspace_id);
  IF v_tpl IS NULL THEN RETURN; END IF;
  SELECT w.timezone INTO v_tz FROM workspaces w WHERE w.id = p_workspace_id;
  IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names n WHERE n.name = v_tz) THEN v_tz := 'UTC'; END IF;
  v_day0 := (p_after AT TIME ZONE v_tz)::date;
  RETURN QUERY
  SELECT s.inst FROM (
    SELECT DISTINCT ((v_day0 + g.i) + sl.slot_time) AT TIME ZONE v_tz AS inst
    FROM generate_series(0, 62) g(i)
    JOIN queue_template_slots sl ON sl.template_id = v_tpl AND sl.weekday = extract(isodow FROM v_day0 + g.i)::int
  ) s
  WHERE s.inst > p_after
    AND NOT EXISTS (
      SELECT 1 FROM publishing_posts p
      WHERE p.social_account_id = p_account_id AND p.scheduled_at = s.inst
        AND (p.status IN ('scheduled', 'publishing') OR (p.status = 'draft' AND p.approval_status = 'pending'))
        AND NOT (p_ignore_queued AND p.queue_template_id IS NOT NULL AND p.status = 'scheduled'))
  ORDER BY s.inst
  LIMIT greatest(1, least(coalesce(p_count, 1), 100));
END;
$$;

-- ============================================================
-- FUNCTIONS FOR MEMBERS
-- ============================================================
-- Next free slots of an account. Taken slots are skipped; deleted posts leave a gap that is filled by the next call.
CREATE OR REPLACE FUNCTION public.next_queue_slots(
  p_account_id uuid, p_workspace_id uuid, p_count integer DEFAULT 1, p_after timestamptz DEFAULT now())
RETURNS SETOF timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR p_account_id IS NULL OR p_workspace_id IS NULL
     OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL
     OR NOT public.can_use_account(auth.uid(), p_account_id, 'post') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY SELECT * FROM public.queue_slots_internal(p_account_id, p_workspace_id, p_count, coalesce(p_after, now()), false);
END;
$$;

-- Save a template (p_id NULL = create). p_slots: [{"weekday": 1..7, "time": "HH:MM"}].
CREATE OR REPLACE FUNCTION public.save_queue_template(
  p_id uuid, p_workspace_id uuid, p_name text, p_slots jsonb, p_make_default boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid := p_id; v_name text := btrim(coalesce(p_name, '')); e jsonb; v_n int := 0; v_first boolean;
BEGIN
  IF auth.uid() IS NULL OR p_workspace_id IS NULL OR NOT public.can_manage_queue_templates(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF length(v_name) < 1 OR length(v_name) > 60 THEN RAISE EXCEPTION 'Name must be 1 to 60 characters'; END IF;
  IF p_slots IS NULL OR jsonb_typeof(p_slots) <> 'array' OR jsonb_array_length(p_slots) > 200 THEN
    RAISE EXCEPTION 'Times are not valid';
  END IF;
  FOR e IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
    IF jsonb_typeof(e) <> 'object' OR (e->>'weekday') !~ '^[1-7]$' OR (e->>'time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION 'Times are not valid';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM queue_templates t WHERE t.workspace_id = p_workspace_id AND lower(btrim(t.name)) = lower(v_name) AND t.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'A template with this name exists';
  END IF;

  IF v_id IS NULL THEN
    v_first := NOT EXISTS (SELECT 1 FROM queue_templates WHERE workspace_id = p_workspace_id);
    INSERT INTO queue_templates (workspace_id, name, is_default, created_by)
    VALUES (p_workspace_id, v_name, false, auth.uid()) RETURNING id INTO v_id;
    IF v_first THEN p_make_default := true; END IF;
  ELSE
    UPDATE queue_templates SET name = v_name, updated_at = now() WHERE id = v_id AND workspace_id = p_workspace_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Not allowed'; END IF;
    DELETE FROM queue_template_slots WHERE template_id = v_id;
  END IF;

  INSERT INTO queue_template_slots (template_id, weekday, slot_time)
  SELECT DISTINCT v_id, (x->>'weekday')::smallint, (x->>'time')::time FROM jsonb_array_elements(p_slots) x;

  IF p_make_default THEN PERFORM public.set_default_queue_template(v_id); END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_default_queue_template(p_template_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM queue_templates WHERE id = p_template_id;
  IF auth.uid() IS NULL OR v_ws IS NULL OR NOT public.can_manage_queue_templates(v_ws, auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE queue_templates SET is_default = false WHERE workspace_id = v_ws AND is_default AND id <> p_template_id;
  UPDATE queue_templates SET is_default = true WHERE id = p_template_id;
  RETURN true;
END;
$$;

-- The default can be deleted only when it is the last template. Posts already queued keep their times.
CREATE OR REPLACE FUNCTION public.delete_queue_template(p_template_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid; v_default boolean;
BEGIN
  SELECT workspace_id, is_default INTO v_ws, v_default FROM queue_templates WHERE id = p_template_id;
  IF auth.uid() IS NULL OR v_ws IS NULL OR NOT public.can_manage_queue_templates(v_ws, auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF v_default AND EXISTS (SELECT 1 FROM queue_templates WHERE workspace_id = v_ws AND id <> p_template_id) THEN
    RAISE EXCEPTION 'Make another template the default first';
  END IF;
  DELETE FROM queue_templates WHERE id = p_template_id;
  RETURN true;
END;
$$;

-- Accounts that use this template (replaces the earlier list for this template).
CREATE OR REPLACE FUNCTION public.set_template_accounts(p_template_id uuid, p_account_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ws uuid; v_ids uuid[]; v_n int;
BEGIN
  SELECT workspace_id INTO v_ws FROM queue_templates WHERE id = p_template_id;
  IF auth.uid() IS NULL OR v_ws IS NULL OR NOT public.can_manage_queue_templates(v_ws, auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT coalesce(array_agg(a.id), '{}') INTO v_ids FROM social_accounts a
  WHERE a.id = ANY ((coalesce(p_account_ids, '{}'::uuid[]))[1:500])
    AND (a.workspace_id = v_ws OR (a.workspace_id IS NULL AND a.user_id = auth.uid()))
    AND public.can_use_account(auth.uid(), a.id, 'view');
  -- Accounts the caller cannot see stay as they are.
  DELETE FROM queue_template_accounts x
  WHERE x.template_id = p_template_id AND NOT (x.account_id = ANY (v_ids))
    AND public.can_use_account(auth.uid(), x.account_id, 'view');
  INSERT INTO queue_template_accounts (account_id, template_id)
  SELECT unnest(v_ids), p_template_id
  ON CONFLICT (account_id) DO UPDATE SET template_id = excluded.template_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- Marks posts that were placed by a template (own posts that are still scheduled or waiting for approval).
CREATE OR REPLACE FUNCTION public.mark_posts_queued(p_post_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_n int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE publishing_posts p
  SET queue_template_id = public.account_queue_template(p.social_account_id, p.workspace_id)
  WHERE p.id = ANY ((coalesce(p_post_ids, '{}'::uuid[]))[1:200]) AND p.user_id = auth.uid()
    AND p.workspace_id IS NOT NULL AND p.social_account_id IS NOT NULL
    AND p.status IN ('scheduled', 'draft');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- Requeue: queued posts of the account that are still scheduled move to the earliest free slots, in their old order.
-- Nothing else moves; deleting a post alone never shifts the others.
CREATE OR REPLACE FUNCTION public.requeue_account_posts(p_account_id uuid, p_workspace_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ids uuid[]; v_slots timestamptz[]; v_n int := 0; i int;
BEGIN
  IF auth.uid() IS NULL OR p_account_id IS NULL OR p_workspace_id IS NULL
     OR public.workspace_role(p_workspace_id, auth.uid()) IS NULL
     OR NOT public.can_use_account(auth.uid(), p_account_id, 'post') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_account_id::text));
  SELECT coalesce(array_agg(id ORDER BY scheduled_at, id), '{}') INTO v_ids FROM (
    SELECT p.id, p.scheduled_at FROM publishing_posts p
    WHERE p.social_account_id = p_account_id AND p.workspace_id = p_workspace_id
      AND p.queue_template_id IS NOT NULL AND p.status = 'scheduled' AND p.scheduled_at > now()
    ORDER BY p.scheduled_at, p.id LIMIT 100) q;
  IF coalesce(array_length(v_ids, 1), 0) = 0 THEN RETURN 0; END IF;
  SELECT array_agg(s ORDER BY s) INTO v_slots
  FROM public.queue_slots_internal(p_account_id, p_workspace_id, array_length(v_ids, 1), now(), true) s;
  IF coalesce(array_length(v_slots, 1), 0) < array_length(v_ids, 1) THEN RETURN 0; END IF;
  FOR i IN 1..array_length(v_ids, 1) LOOP
    UPDATE publishing_posts SET scheduled_at = v_slots[i] WHERE id = v_ids[i] AND scheduled_at IS DISTINCT FROM v_slots[i];
    IF FOUND THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN v_n;
END;
$$;

-- ============================================================
-- GRANTS
-- ============================================================
REVOKE EXECUTE ON FUNCTION public.can_manage_queue_templates(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.account_queue_template(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.queue_slots_internal(uuid, uuid, integer, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.next_queue_slots(uuid, uuid, integer, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.save_queue_template(uuid, uuid, text, jsonb, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_default_queue_template(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_queue_template(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_template_accounts(uuid, uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_posts_queued(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.requeue_account_posts(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_queue_slots(uuid, uuid, integer, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_queue_template(uuid, uuid, text, jsonb, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_default_queue_template(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_queue_template(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_template_accounts(uuid, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_posts_queued(uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.requeue_account_posts(uuid, uuid) TO authenticated, service_role;
