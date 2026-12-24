/*
  # Own name for a connected account, and the count shown before disconnecting

  account_display_name is what every screen shows. A nickname is copied into it, and the
  network's name is kept in network_name, so a reconnect cannot overwrite the nickname.
  Additive. Idempotent.
*/
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS nickname text,
  ADD COLUMN IF NOT EXISTS network_name text;

CREATE OR REPLACE FUNCTION public.apply_account_nickname()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.nickname IS NOT NULL THEN
    IF OLD.nickname IS NULL OR NEW.account_display_name IS DISTINCT FROM OLD.account_display_name THEN
      NEW.network_name := NEW.account_display_name;
    END IF;
    NEW.account_display_name := NEW.nickname;
  ELSIF OLD.nickname IS NOT NULL THEN
    IF NEW.account_display_name IS NOT DISTINCT FROM OLD.account_display_name THEN
      NEW.account_display_name := coalesce(NEW.network_name, NEW.account_display_name);
    END IF;
    NEW.network_name := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER apply_account_nickname_trg BEFORE UPDATE ON public.social_accounts
  FOR EACH ROW EXECUTE FUNCTION public.apply_account_nickname();

-- Who may disconnect an account may rename it (managed_accounts).
CREATE OR REPLACE FUNCTION public.rename_account(p_workspace_id uuid, p_account_id uuid, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
BEGIN
  IF p_account_id IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.managed_accounts(p_workspace_id, v_uid, p_account_id)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'The name can have at most 80 characters';
  END IF;
  UPDATE social_accounts a SET nickname = v_name WHERE a.id = p_account_id;
END;
$$;

-- Posts of any author that still wait to go out on these accounts.
CREATE OR REPLACE FUNCTION public.account_pending_posts(p_workspace_id uuid, p_account_ids uuid[])
RETURNS int LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_account_ids) x WHERE x IS NOT NULL);
BEGIN
  IF public.workspace_role(p_workspace_id, v_uid) IS NULL OR EXISTS (
      SELECT 1 FROM unnest(v_ids) x
      WHERE x NOT IN (SELECT m.account_id FROM public.managed_accounts(p_workspace_id, v_uid, NULL) m)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN (SELECT count(*)::int FROM publishing_posts p
          WHERE p.social_account_id = ANY (v_ids)
            AND (p.status IN ('scheduled', 'queued', 'publishing') OR p.approval_status = 'pending'));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rename_account(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.account_pending_posts(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_account(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.account_pending_posts(uuid, uuid[]) TO authenticated, service_role;
