-- Payments fix. Records a payment event and its effect in one transaction, so a
-- repeat never credits twice and a failed event leaves nothing behind.
-- Apply this before deploying razorpay-payments and razorpay-webhook.

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  -- Replaced by a newer plan, but the provider has not confirmed the cancellation yet.
  ADD COLUMN IF NOT EXISTS gateway_cancel_pending boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_razorpay_order_id_key
  ON public.subscriptions (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS subscriptions_gateway_cancel_idx
  ON public.subscriptions (user_id) WHERE gateway_cancel_pending;

ALTER TABLE public.payment_events
  ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'applied' CHECK (outcome IN ('applied', 'ignored', 'rejected')),
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS granted_payment_id text;
-- One payment gives credits once, whatever events report it.
CREATE UNIQUE INDEX IF NOT EXISTS payment_events_granted_payment_key
  ON public.payment_events (granted_payment_id) WHERE granted_payment_id IS NOT NULL;

-- The caller decides from data it has read. This function locks the same data and
-- raises 'stale_state' if it has changed, so the caller reads and decides again.
CREATE OR REPLACE FUNCTION public.apply_payment_event(
  p_event_id text, p_event_type text, p_entity_id text, p_entity_type text, p_payload jsonb,
  p_action jsonb, p_subscription_id uuid, p_expected_status text, p_expected_payment_id text, p_expected_others uuid[]
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_kind text := p_action->>'kind';
  v_grant boolean := COALESCE(p_action->>'kind' IN ('activate', 'renew'), false);
  v_invoice jsonb := p_action->'invoice';
  v_event uuid;
  v_user uuid;
  v_sub subscriptions%ROWTYPE;
  v_others uuid[];
  v_plan text;
  v_bank integer;
  v_result jsonb;
BEGIN
  IF v_kind IS NULL OR v_kind NOT IN ('ignore', 'reject', 'activate', 'renew', 'end', 'set_status', 'payment_failed', 'invoice') THEN
    RAISE EXCEPTION 'Unknown payment action';
  END IF;
  IF v_grant AND (p_action->>'paymentId' IS NULL OR p_action->>'paidAt' IS NULL
     OR p_action->>'periodStart' IS NULL OR p_action->>'periodEnd' IS NULL) THEN
    RAISE EXCEPTION 'Incomplete payment action';
  END IF;

  -- A second delivery waits here for the first. Rejected events may be sent again after a repair.
  INSERT INTO payment_events AS e (event_id, event_type, entity_id, entity_type, payload, outcome, reason, granted_payment_id)
  VALUES (p_event_id, p_event_type, p_entity_id, p_entity_type, p_payload,
    CASE v_kind WHEN 'ignore' THEN 'ignored' WHEN 'reject' THEN 'rejected' ELSE 'applied' END,
    p_action->>'reason', CASE WHEN v_grant THEN p_action->>'paymentId' END)
  ON CONFLICT (event_id) DO UPDATE
    SET outcome = EXCLUDED.outcome, reason = EXCLUDED.reason,
        granted_payment_id = EXCLUDED.granted_payment_id, processed_at = now()
    WHERE e.outcome = 'rejected'
  RETURNING e.id INTO v_event;
  IF v_event IS NULL THEN RETURN 'duplicate'; END IF;
  IF v_kind IN ('ignore', 'reject') THEN RETURN 'applied'; END IF;

  SELECT user_id INTO v_user FROM subscriptions WHERE id = p_subscription_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription not found'; END IF;
  -- The profile row is the per-user lock.
  SELECT plan, COALESCE(token_bank, 0) INTO v_plan, v_bank FROM users_profile WHERE id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found'; END IF;
  SELECT * INTO v_sub FROM subscriptions WHERE id = p_subscription_id FOR UPDATE;
  SELECT COALESCE(array_agg(id), '{}'::uuid[]) INTO v_others FROM subscriptions
  WHERE user_id = v_user AND id <> p_subscription_id AND status IN ('active', 'paused');
  IF v_sub.status IS DISTINCT FROM p_expected_status
     OR v_sub.razorpay_payment_id IS DISTINCT FROM p_expected_payment_id
     OR NOT (v_others @> COALESCE(p_expected_others, '{}'::uuid[]) AND v_others <@ COALESCE(p_expected_others, '{}'::uuid[])) THEN
    RAISE EXCEPTION 'stale_state';
  END IF;

  IF v_kind = 'activate' THEN
    -- The new plan replaces any other one, so a later cancellation of the old plan changes nothing.
    UPDATE subscriptions
    SET status = 'cancelled', cancelled_at = now(),
        gateway_cancel_pending = COALESCE(left(razorpay_subscription_id, 4) = 'sub_', false)
    WHERE id = ANY (v_others);
    UPDATE subscriptions
    SET status = 'active', razorpay_payment_id = p_action->>'paymentId', paid_at = (p_action->>'paidAt')::timestamptz,
        current_period_start = (p_action->>'periodStart')::timestamptz,
        current_period_end = (p_action->>'periodEnd')::timestamptz, previous_plan = v_plan
    WHERE id = v_sub.id;
    v_result := allocate_tokens_on_payment(v_user, v_sub.plan, v_sub.id);
    IF NOT COALESCE((v_result->>'success')::boolean, false) THEN RAISE EXCEPTION 'Credits could not be added'; END IF;

  ELSIF v_kind = 'renew' THEN
    -- A late event for an earlier period must not move the dates back.
    UPDATE subscriptions
    SET status = 'active',
        razorpay_payment_id = CASE WHEN paid_at > (p_action->>'paidAt')::timestamptz THEN razorpay_payment_id ELSE p_action->>'paymentId' END,
        paid_at = GREATEST(paid_at, (p_action->>'paidAt')::timestamptz),
        current_period_start = GREATEST(current_period_start, (p_action->>'periodStart')::timestamptz),
        current_period_end = GREATEST(current_period_end, (p_action->>'periodEnd')::timestamptz)
    WHERE id = v_sub.id;
    v_result := monthly_token_reset(v_user);
    IF NOT COALESCE((v_result->>'success')::boolean, false) THEN RAISE EXCEPTION 'Credits could not be added'; END IF;

  ELSIF v_kind = 'end' THEN
    UPDATE subscriptions
    SET status = p_action->>'status', cancelled_at = CASE WHEN p_action->>'status' = 'cancelled' THEN now() ELSE cancelled_at END
    WHERE id = v_sub.id;
    -- The plan check keeps a plan that was given in another way, for example by an admin.
    IF COALESCE((p_action->>'downgrade')::boolean, false) AND v_plan = v_sub.plan THEN
      UPDATE users_profile SET plan = 'free', token_bank = 150, updated_at = now() WHERE id = v_user;
      INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, subscription_id, description)
      VALUES (v_user, 150 - v_bank, 150, 'admin_adjustment', 'free', v_sub.id, 'Subscription ended: moved to the free plan');
    END IF;

  ELSIF v_kind = 'set_status' THEN
    UPDATE subscriptions SET status = p_action->>'status' WHERE id = v_sub.id;

  ELSIF v_kind = 'payment_failed' THEN
    UPDATE subscriptions SET retry_count = COALESCE(retry_count, 0) + 1, last_retry_at = now() WHERE id = v_sub.id;
  END IF;

  IF jsonb_typeof(v_invoice) = 'object' THEN
    INSERT INTO invoices AS i (user_id, subscription_id, razorpay_invoice_id, razorpay_invoice_number, invoice_number,
      plan, amount, currency, status, paid_at, download_url, line_items, metadata)
    VALUES (v_user, v_sub.id, v_invoice->>'razorpayInvoiceId', v_invoice->>'razorpayInvoiceNumber', v_invoice->>'invoiceNumber',
      v_sub.plan, (v_invoice->>'amount')::integer, v_invoice->>'currency', v_invoice->>'status',
      (v_invoice->>'paidAt')::timestamptz, v_invoice->>'downloadUrl',
      CASE WHEN v_invoice->>'description' IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object(
        'description', v_invoice->>'description', 'amount', (v_invoice->>'amount')::integer,
        'currency', v_invoice->>'currency', 'quantity', 1)) END,
      COALESCE(v_invoice->'metadata', '{}'::jsonb))
    ON CONFLICT (razorpay_invoice_id) DO UPDATE SET
      status = CASE WHEN i.status = 'paid' THEN 'paid' ELSE EXCLUDED.status END,
      paid_at = COALESCE(i.paid_at, EXCLUDED.paid_at),
      razorpay_invoice_number = COALESCE(EXCLUDED.razorpay_invoice_number, i.razorpay_invoice_number),
      download_url = COALESCE(EXCLUDED.download_url, i.download_url),
      updated_at = now();
  END IF;
  RETURN 'applied';
END $$;

REVOKE ALL ON FUNCTION public.apply_payment_event(text, text, text, text, jsonb, jsonb, uuid, text, text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_payment_event(text, text, text, text, jsonb, jsonb, uuid, text, text, uuid[]) TO service_role;
