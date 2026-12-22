/*
  # White label settings (ADR-026)

  - workspace_branding: one row per workspace with brand name, colours, logo, favicon, login page image and
    background, custom domain and sender email (saved as pending verification), privacy and terms links and the
    Google Tag Manager id.
  - Every active member reads the row (to show the brand); only the owner and admins write it (ADR-007).
  - domain_status is set by a trigger and cannot be written by users. Real DNS checks and domain routing are
    infrastructure and are not part of this migration.
  - Storage bucket "branding": public images, max 3 MB, png / jpeg / webp / ico only (no SVG).
    Objects live under <workspace id>/<random>.<ext> and only the owner and admins of that workspace can add or remove.

  Additive and idempotent. No existing row is changed.
*/
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.workspace_branding (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  brand_name text CHECK (brand_name IS NULL OR char_length(brand_name) BETWEEN 1 AND 60),
  primary_color text CHECK (primary_color IS NULL OR primary_color ~ '^#[0-9a-fA-F]{6}$'),
  secondary_color text CHECK (secondary_color IS NULL OR secondary_color ~ '^#[0-9a-fA-F]{6}$'),
  sidebar_color text CHECK (sidebar_color IS NULL OR sidebar_color ~ '^#[0-9a-fA-F]{6}$'),
  login_bg_color text CHECK (login_bg_color IS NULL OR login_bg_color ~ '^#[0-9a-fA-F]{6}$'),
  logo_url text CHECK (logo_url IS NULL OR (char_length(logo_url) <= 500 AND logo_url ~* '^https://')),
  favicon_url text CHECK (favicon_url IS NULL OR (char_length(favicon_url) <= 500 AND favicon_url ~* '^https://')),
  login_image_url text CHECK (login_image_url IS NULL OR (char_length(login_image_url) <= 500 AND login_image_url ~* '^https://')),
  custom_domain text CHECK (custom_domain IS NULL OR (char_length(custom_domain) <= 253
    AND custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')),
  domain_status text NOT NULL DEFAULT 'none' CHECK (domain_status IN ('none', 'pending_verification', 'verified')),
  sender_email text CHECK (sender_email IS NULL OR (char_length(sender_email) <= 254
    AND sender_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  privacy_url text CHECK (privacy_url IS NULL OR (char_length(privacy_url) <= 500 AND privacy_url ~* '^https?://')),
  terms_url text CHECK (terms_url IS NULL OR (char_length(terms_url) <= 500 AND terms_url ~* '^https?://')),
  gtm_id text CHECK (gtm_id IS NULL OR gtm_id ~ '^GTM-[A-Z0-9]{4,10}$'),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.workspace_branding ENABLE ROW LEVEL SECURITY;

-- The domain is pending until infrastructure checks it. A user can never mark it verified.
CREATE OR REPLACE FUNCTION public.workspace_branding_before_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.custom_domain IS NULL THEN
    NEW.domain_status := 'none';
  ELSIF TG_OP = 'INSERT' OR NEW.custom_domain IS DISTINCT FROM OLD.custom_domain THEN
    NEW.domain_status := 'pending_verification';
  ELSE
    NEW.domain_status := OLD.domain_status;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS workspace_branding_before_write ON public.workspace_branding;
CREATE TRIGGER workspace_branding_before_write BEFORE INSERT OR UPDATE ON public.workspace_branding
  FOR EACH ROW EXECUTE FUNCTION public.workspace_branding_before_write();

-- Same helper as the queue templates migration, repeated so this file stands alone.
CREATE OR REPLACE FUNCTION public.is_workspace_member_self(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.workspace_role(p_workspace_id, auth.uid()) IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.is_workspace_member_self(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_member_self(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS wb_select ON public.workspace_branding;
CREATE POLICY wb_select ON public.workspace_branding FOR SELECT TO authenticated
  USING (public.is_workspace_member_self(workspace_id));
DROP POLICY IF EXISTS wb_insert ON public.workspace_branding;
CREATE POLICY wb_insert ON public.workspace_branding FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_workspace(workspace_id));
DROP POLICY IF EXISTS wb_update ON public.workspace_branding;
CREATE POLICY wb_update ON public.workspace_branding FOR UPDATE TO authenticated
  USING (public.can_manage_workspace(workspace_id)) WITH CHECK (public.can_manage_workspace(workspace_id));
DROP POLICY IF EXISTS wb_delete ON public.workspace_branding;
CREATE POLICY wb_delete ON public.workspace_branding FOR DELETE TO authenticated
  USING (public.can_manage_workspace(workspace_id));

REVOKE ALL ON public.workspace_branding FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.workspace_branding TO authenticated;
GRANT INSERT (workspace_id, brand_name, primary_color, secondary_color, sidebar_color, login_bg_color, logo_url, favicon_url,
  login_image_url, custom_domain, sender_email, privacy_url, terms_url, gtm_id) ON public.workspace_branding TO authenticated;
GRANT UPDATE (brand_name, primary_color, secondary_color, sidebar_color, login_bg_color, logo_url, favicon_url,
  login_image_url, custom_domain, sender_email, privacy_url, terms_url, gtm_id) ON public.workspace_branding TO authenticated;

-- ============================================================
-- STORAGE
-- ============================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('branding', 'branding', true, 3145728,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- First folder must be a workspace id that the caller owns or administers.
CREATE OR REPLACE FUNCTION public.can_manage_branding_object(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN (storage.foldername(p_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN public.can_manage_workspace(((storage.foldername(p_name))[1])::uuid) ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.can_manage_branding_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_branding_object(text) TO authenticated;

DROP POLICY IF EXISTS branding_insert ON storage.objects;
CREATE POLICY branding_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'branding' AND public.can_manage_branding_object(name));
DROP POLICY IF EXISTS branding_select ON storage.objects;
CREATE POLICY branding_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'branding' AND public.can_manage_branding_object(name));
DROP POLICY IF EXISTS branding_delete ON storage.objects;
CREATE POLICY branding_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'branding' AND public.can_manage_branding_object(name));
