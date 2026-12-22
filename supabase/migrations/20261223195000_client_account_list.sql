SET LOCAL lock_timeout = '5s';
/*
  Client tab of the composer (T-442): client members and the accounts assigned to them (ADR-007).
  Same rule as dashboard_publishing_table(p_kind = 'client'): clients are members with role client,
  accounts come from member_account_access, only accounts the caller may see, never shown to a client.
*/
CREATE OR REPLACE FUNCTION public.list_client_accounts(p_workspace_id uuid)
RETURNS TABLE (client_id uuid, client_name text, account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR coalesce(public.workspace_role(p_workspace_id, v_uid), 'client') = 'client' THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
    SELECT m.user_id, coalesce(nullif(btrim(u.full_name), ''), u.email), x.account_id
    FROM public.workspace_members m
    JOIN public.users_profile u ON u.id = m.user_id
    JOIN public.member_account_access x ON x.workspace_id = m.workspace_id AND x.user_id = m.user_id
    WHERE m.workspace_id = p_workspace_id AND m.role = 'client' AND m.status = 'active'
      AND x.account_id IN (SELECT v.account_id FROM public.visible_accounts(p_workspace_id, v_uid) v)
    ORDER BY 2, 1, 3
    LIMIT 5000;
END $$;
REVOKE ALL ON FUNCTION public.list_client_accounts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_client_accounts(uuid) TO authenticated, service_role;
