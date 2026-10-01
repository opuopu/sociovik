/*
# Security Fixes: RLS Policies, Token Atomicity, PKCE Storage

Fixes 3 critical vulnerabilities from prior security audit:
1. Open INSERT policies on notifications, audit_logs, activity_logs
2. Non-atomic token deduction race condition
3. Missing metadata column on platform_oauth_state for PKCE code_verifier storage

Also adds encrypted token columns to social_accounts for AES-256-GCM encryption.
*/

DROP POLICY IF EXISTS "notif_insert" ON notifications;
CREATE POLICY "notif_insert" ON notifications FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR (workspace_id IS NOT NULL AND is_workspace_member(workspace_id)));

DROP POLICY IF EXISTS "audit_insert" ON audit_logs;
CREATE POLICY "audit_insert" ON audit_logs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR (workspace_id IS NOT NULL AND get_workspace_role(workspace_id) IN ('admin','manager','master_admin')));

DROP POLICY IF EXISTS "activity_insert" ON activity_logs;
CREATE POLICY "activity_insert" ON activity_logs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR (workspace_id IS NOT NULL AND is_workspace_member(workspace_id)));

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'platform_oauth_state' AND column_name = 'metadata') THEN
    ALTER TABLE platform_oauth_state ADD COLUMN metadata jsonb DEFAULT '{}'::jsonb;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION deduct_tokens_atomic(p_user_id uuid, p_token_cost integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_current_bank integer; v_new_bank integer; v_monthly_used integer;
BEGIN
  SELECT token_bank, tokens_used_this_month INTO v_current_bank, v_monthly_used
  FROM users_profile WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'User profile not found'); END IF;
  IF v_current_bank < p_token_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient tokens', 'token_bank', v_current_bank, 'required', p_token_cost);
  END IF;
  v_new_bank := v_current_bank - p_token_cost;
  UPDATE users_profile SET token_bank = v_new_bank, tokens_used_this_month = (v_monthly_used ?? 0) + p_token_cost, updated_at = now() WHERE id = p_user_id;
  RETURN jsonb_build_object('success', true, 'token_bank', v_new_bank, 'tokens_used_this_month', (v_monthly_used ?? 0) + p_token_cost);
END; $$;

GRANT EXECUTE ON FUNCTION deduct_tokens_atomic TO authenticated;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'access_token_encrypted') THEN
    ALTER TABLE social_accounts ADD COLUMN access_token_encrypted text DEFAULT '';
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'refresh_token_encrypted') THEN
    ALTER TABLE social_accounts ADD COLUMN refresh_token_encrypted text DEFAULT '';
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'encryption_iv') THEN
    ALTER TABLE social_accounts ADD COLUMN encryption_iv text DEFAULT '';
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'social_accounts' AND column_name = 'extra_data_encrypted') THEN
    ALTER TABLE social_accounts ADD COLUMN extra_data_encrypted jsonb DEFAULT '{}'::jsonb;
  END IF;
END $$;
