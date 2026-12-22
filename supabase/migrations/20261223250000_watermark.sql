SET LOCAL lock_timeout = '5s';
/*
  Watermark setting (ADR-031, task T-454). Additive.
  One row per workspace: a text or an image mark, position (9 spots), size and opacity.
  The mark is drawn in the browser before upload, so nothing else is stored.
  No direct table rights. Members who are not clients read; owner and admin change.
*/
CREATE TABLE IF NOT EXISTS public.watermark_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  mode         text NOT NULL DEFAULT 'text' CHECK (mode IN ('text', 'image')),
  text_value   text NOT NULL DEFAULT '' CHECK (char_length(text_value) <= 60),
  image_url    text CHECK (image_url IS NULL OR (char_length(image_url) <= 2048 AND image_url ~* '^https://[^[:space:]]+$')),
  mark_position     text NOT NULL DEFAULT 'bottom-right' CHECK (mark_position IN (
    'top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right')),
  size_pct     integer NOT NULL DEFAULT 20 CHECK (size_pct BETWEEN 5 AND 60),
  opacity_pct  integer NOT NULL DEFAULT 70 CHECK (opacity_pct BETWEEN 10 AND 100),
  apply_by_default boolean NOT NULL DEFAULT false,
  updated_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.watermark_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.watermark_settings FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_watermark_settings(p_workspace_id uuid)
RETURNS TABLE (mode text, text_value text, image_url text, mark_position text, size_pct integer, opacity_pct integer, apply_by_default boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.workspace_role(p_workspace_id, auth.uid()), 'client') = 'client' THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY SELECT w.mode, w.text_value, w.image_url, w.mark_position, w.size_pct, w.opacity_pct, w.apply_by_default
    FROM public.watermark_settings w WHERE w.workspace_id = p_workspace_id;
END $$;
REVOKE ALL ON FUNCTION public.get_watermark_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_watermark_settings(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_watermark_settings(
  p_workspace_id uuid, p_mode text, p_text text, p_image_url text, p_position text,
  p_size_pct integer, p_opacity_pct integer, p_apply_by_default boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.workspace_role(p_workspace_id, auth.uid()) IN ('owner', 'admin', 'master_admin'), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  INSERT INTO public.watermark_settings AS w (workspace_id, mode, text_value, image_url, mark_position, size_pct, opacity_pct, apply_by_default, updated_by, updated_at)
  VALUES (p_workspace_id, p_mode, btrim(coalesce(p_text, '')), nullif(btrim(coalesce(p_image_url, '')), ''), p_position,
          p_size_pct, p_opacity_pct, coalesce(p_apply_by_default, false), auth.uid(), now())
  ON CONFLICT (workspace_id) DO UPDATE SET mode = excluded.mode, text_value = excluded.text_value, image_url = excluded.image_url,
    mark_position = excluded.mark_position, size_pct = excluded.size_pct, opacity_pct = excluded.opacity_pct,
    apply_by_default = excluded.apply_by_default, updated_by = excluded.updated_by, updated_at = now();
END $$;
REVOKE ALL ON FUNCTION public.set_watermark_settings(uuid, text, text, text, text, integer, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_watermark_settings(uuid, text, text, text, text, integer, integer, boolean) TO authenticated, service_role;
