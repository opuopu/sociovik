-- Every paid renewal adds the monthly tokens.
-- Before, tokens were added only when 30 days had passed since the last reset, so a
-- renewal after 28 days (February), or after a late first event, was paid but added nothing.
-- The only caller is apply_payment_event, which accepts each payment once
-- (payment_events_granted_payment_key), so no date check is needed here.
CREATE OR REPLACE FUNCTION public.monthly_token_reset(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_plan text;
  v_bank integer;
  v_tokens_to_add integer;
BEGIN
  SELECT plan, COALESCE(token_bank, 0) INTO v_plan, v_bank FROM users_profile WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'User profile not found');
  END IF;

  v_tokens_to_add := CASE v_plan
    WHEN 'essential' THEN 8500
    WHEN 'premium' THEN 25000
    WHEN 'ultimate' THEN 60000
    WHEN 'free' THEN 150
    ELSE 0
  END;

  UPDATE users_profile
  SET token_bank = v_bank + v_tokens_to_add, tokens_used_this_month = 0, last_monthly_reset = now(), updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, description)
  VALUES (p_user_id, v_tokens_to_add, v_bank + v_tokens_to_add, 'monthly_reset', v_plan, 'Monthly token reset');

  RETURN jsonb_build_object('success', true, 'reset', true,
    'token_bank', v_bank + v_tokens_to_add, 'tokens_added', v_tokens_to_add);
END $$;

REVOKE ALL ON FUNCTION public.monthly_token_reset(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.monthly_token_reset(uuid) TO service_role;
