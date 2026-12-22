SET LOCAL lock_timeout = '5s';
/*
  Own link shortener (ADR-028, task T-449). Additive.
  - short_links: one row per short code. clicks is a running total; short_link_clicks is the log
    (time, referrer host, country). No IP address or other personal data is stored.
  - short_link_settings: per workspace, "shorten links in posts" on or off, plus networks to leave out.
  - No direct table rights. Team functions check the role; resolve_short_link is the only anon entry
    and returns nothing but the target.
*/
CREATE TABLE IF NOT EXISTS public.short_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  code         text NOT NULL CHECK (code ~ '^[0-9A-Za-z]{7}$'),
  target_url   text NOT NULL CHECK (char_length(target_url) <= 2048 AND target_url ~* '^https?://[^[:space:]]+$'),
  created_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  post_id      uuid REFERENCES public.publishing_posts(id) ON DELETE SET NULL,
  clicks       bigint NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS short_links_code_key ON public.short_links (code);
CREATE UNIQUE INDEX IF NOT EXISTS short_links_post_url_key ON public.short_links (workspace_id, post_id, target_url) WHERE post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS short_links_ws_idx ON public.short_links (workspace_id, created_at DESC);
ALTER TABLE public.short_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.short_links FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.short_link_clicks (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  link_id       uuid NOT NULL REFERENCES public.short_links(id) ON DELETE CASCADE,
  clicked_at    timestamptz NOT NULL DEFAULT now(),
  referrer_host text CHECK (referrer_host IS NULL OR char_length(referrer_host) <= 253),
  country       text CHECK (country IS NULL OR country ~ '^[A-Z]{2}$')
);
CREATE INDEX IF NOT EXISTS short_link_clicks_link_idx ON public.short_link_clicks (link_id, clicked_at DESC);
ALTER TABLE public.short_link_clicks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.short_link_clicks FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.short_link_settings (
  workspace_id       uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  auto_shorten       boolean NOT NULL DEFAULT false,
  excluded_platforms text[] NOT NULL DEFAULT '{}',
  updated_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.short_link_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.short_link_settings FROM PUBLIC, anon, authenticated;

-- 7 random letters and digits (62^7, about 3.5e12). Unguessable in practice and not in order.
CREATE OR REPLACE FUNCTION public.new_short_code()
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
DECLARE
  alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  bytes bytea := uuid_send(gen_random_uuid());
  out text := '';
  b int;
  i int := 0;
BEGIN
  WHILE char_length(out) < 7 LOOP
    IF i >= 16 THEN bytes := uuid_send(gen_random_uuid()); i := 0; END IF;
    b := get_byte(bytes, i); i := i + 1;
    IF b < 248 THEN out := out || substr(alphabet, (b % 62) + 1, 1); END IF; -- 248 = 4 x 62: no bias
  END LOOP;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.new_short_code() FROM PUBLIC, anon, authenticated;

-- Used by the publisher (service role) and by create_short_link. Same post and address give the same code.
CREATE OR REPLACE FUNCTION public.create_short_link_internal(p_workspace_id uuid, p_url text, p_post_id uuid, p_user uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_code text; v_try int := 0;
BEGIN
  IF p_url IS NULL OR p_url !~* '^https?://[^[:space:]]+$' OR char_length(p_url) > 2048 THEN
    RAISE EXCEPTION 'Only http and https addresses can be shortened';
  END IF;
  IF p_post_id IS NOT NULL THEN
    SELECT code INTO v_code FROM public.short_links
    WHERE workspace_id = p_workspace_id AND post_id = p_post_id AND target_url = p_url;
    IF v_code IS NOT NULL THEN RETURN v_code; END IF;
  END IF;
  LOOP
    v_try := v_try + 1;
    v_code := public.new_short_code();
    BEGIN
      INSERT INTO public.short_links (workspace_id, code, target_url, created_by, post_id)
      VALUES (p_workspace_id, v_code, p_url, p_user, p_post_id);
      RETURN v_code;
    EXCEPTION WHEN unique_violation THEN
      IF p_post_id IS NOT NULL THEN
        SELECT code INTO v_code FROM public.short_links
        WHERE workspace_id = p_workspace_id AND post_id = p_post_id AND target_url = p_url;
        IF v_code IS NOT NULL THEN RETURN v_code; END IF;
      END IF;
      IF v_try >= 5 THEN RAISE EXCEPTION 'Could not make a short code. Try again'; END IF;
    END;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.create_short_link_internal(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_short_link_internal(uuid, text, uuid, uuid) TO service_role;

-- Team member who is not a client.
CREATE OR REPLACE FUNCTION public.can_use_short_links(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND coalesce(public.workspace_role(p_workspace_id, auth.uid()), 'client') <> 'client';
$$;
REVOKE ALL ON FUNCTION public.can_use_short_links(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_use_short_links(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_short_link(p_workspace_id uuid, p_url text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.can_use_short_links(p_workspace_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN public.create_short_link_internal(p_workspace_id, btrim(p_url), NULL, auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.create_short_link(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_short_link(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_short_links(p_workspace_id uuid, p_search text DEFAULT NULL, p_limit int DEFAULT 50, p_offset int DEFAULT 0)
RETURNS TABLE (id uuid, code text, target_url text, clicks bigint, created_at timestamptz, created_by_name text, post_id uuid, can_delete boolean, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_pat text := nullif(btrim(coalesce(p_search, '')), '');
BEGIN
  IF NOT public.can_use_short_links(p_workspace_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF v_pat IS NOT NULL THEN v_pat := '%' || replace(replace(replace(v_pat, '\', '\\'), '%', '\%'), '_', '\_') || '%'; END IF;
  RETURN QUERY
    SELECT l.id, l.code, l.target_url, l.clicks, l.created_at,
           coalesce(nullif(btrim(u.full_name), ''), 'Team member'), l.post_id,
           l.created_by = auth.uid() OR coalesce(public.workspace_role(l.workspace_id, auth.uid()) IN ('owner', 'admin', 'master_admin', 'manager'), false),
           count(*) OVER ()
    FROM public.short_links l LEFT JOIN public.users_profile u ON u.id = l.created_by
    WHERE l.workspace_id = p_workspace_id
      AND (v_pat IS NULL OR l.target_url ILIKE v_pat OR l.code ILIKE v_pat)
    ORDER BY l.created_at DESC, l.id
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0);
END $$;
REVOKE ALL ON FUNCTION public.list_short_links(uuid, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_short_links(uuid, text, int, int) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_short_link(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE l public.short_links%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.short_links WHERE id = p_id;
  IF NOT FOUND OR NOT public.can_use_short_links(l.workspace_id)
     OR NOT (l.created_by = auth.uid() OR coalesce(public.workspace_role(l.workspace_id, auth.uid()) IN ('owner', 'admin', 'master_admin', 'manager'), false)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  DELETE FROM public.short_links WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_short_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_short_link(uuid) TO authenticated, service_role;

-- Settings: any non-client member may read; owner, admin and manager may change (same people as the other Setup pages).
CREATE OR REPLACE FUNCTION public.get_short_link_settings(p_workspace_id uuid)
RETURNS TABLE (auto_shorten boolean, excluded_platforms text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.can_use_short_links(p_workspace_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY SELECT s.auto_shorten, s.excluded_platforms FROM public.short_link_settings s WHERE s.workspace_id = p_workspace_id
    UNION ALL SELECT false, '{}'::text[] WHERE NOT EXISTS (SELECT 1 FROM public.short_link_settings s WHERE s.workspace_id = p_workspace_id);
END $$;
REVOKE ALL ON FUNCTION public.get_short_link_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_short_link_settings(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_short_link_settings(p_workspace_id uuid, p_auto boolean, p_excluded text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ex text[];
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.workspace_role(p_workspace_id, auth.uid()) IN ('owner', 'admin', 'master_admin', 'manager'), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT coalesce(array_agg(DISTINCT lower(btrim(x))), '{}') INTO v_ex FROM unnest(coalesce(p_excluded, '{}')) x WHERE x ~ '^[A-Za-z]{1,30}$';
  INSERT INTO public.short_link_settings (workspace_id, auto_shorten, excluded_platforms, updated_at)
  VALUES (p_workspace_id, coalesce(p_auto, false), v_ex, now())
  ON CONFLICT (workspace_id) DO UPDATE SET auto_shorten = excluded.auto_shorten, excluded_platforms = excluded.excluded_platforms, updated_at = now();
END $$;
REVOKE ALL ON FUNCTION public.set_short_link_settings(uuid, boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_short_link_settings(uuid, boolean, text[]) TO authenticated, service_role;

-- Public redirect: counts the click and returns the target. Nothing else is revealed.
CREATE OR REPLACE FUNCTION public.resolve_short_link(p_code text, p_referrer_host text DEFAULT NULL, p_country text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_url text; v_host text := left(nullif(lower(btrim(coalesce(p_referrer_host, ''))), ''), 253);
        v_cc text := nullif(upper(btrim(coalesce(p_country, ''))), '');
BEGIN
  IF p_code IS NULL OR p_code !~ '^[0-9A-Za-z]{7}$' THEN RETURN NULL; END IF;
  UPDATE public.short_links SET clicks = clicks + 1 WHERE code = p_code RETURNING id, target_url INTO v_id, v_url;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  IF v_cc IS NOT NULL AND v_cc !~ '^[A-Z]{2}$' THEN v_cc := NULL; END IF;
  INSERT INTO public.short_link_clicks (link_id, referrer_host, country) VALUES (v_id, v_host, v_cc);
  RETURN v_url;
END $$;
REVOKE ALL ON FUNCTION public.resolve_short_link(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_short_link(text, text, text) TO anon, authenticated, service_role;
