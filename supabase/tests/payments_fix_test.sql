-- Tests for apply_payment_event in 20261215210000_payments_fix.sql and the
-- renewal tokens in 20261220100000_renewal_tokens.sql.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (name text, ok boolean, detail text);
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
 ('00000000-0000-4000-8000-00000000001a', 'payer@pay.example', now(), 'authenticated', 'authenticated'),
 ('00000000-0000-4000-8000-00000000001b', 'other@pay.example', now(), 'authenticated', 'authenticated');
INSERT INTO public.users_profile (id, email) VALUES
 ('00000000-0000-4000-8000-00000000001a', 'payer@pay.example'),
 ('00000000-0000-4000-8000-00000000001b', 'other@pay.example')
ON CONFLICT (id) DO NOTHING;
UPDATE public.users_profile SET plan = 'free', token_bank = 100
WHERE id IN ('00000000-0000-4000-8000-00000000001a', '00000000-0000-4000-8000-00000000001b');
INSERT INTO public.subscriptions (id, user_id, plan, status, amount, currency, razorpay_order_id, razorpay_subscription_id) VALUES
 ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000001a', 'essential', 'pending', 99900, 'INR', NULL, 'sub_paytest_1'),
 ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000001a', 'ultimate', 'pending', 499900, 'INR', 'order_paytest_2', NULL),
 ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000001b', 'premium', 'pending', 249900, 'INR', 'order_paytest_3', NULL);

-- Calls the function. Returns its result, or "error <code> <message>" with its changes undone.
CREATE FUNCTION pg_temp.apply(p_event text, p_action jsonb, p_sub uuid, p_status text, p_pay text, p_others uuid[] DEFAULT '{}')
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  RETURN public.apply_payment_event(p_event, 'test.event', 'ent_paytest', 'payment', '{"test":true}'::jsonb,
    p_action, p_sub, p_status, p_pay, p_others);
EXCEPTION WHEN OTHERS THEN RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END $$;

-- An activate or renew action in the same shape as payments.ts sends it.
CREATE FUNCTION pg_temp.paid(p_kind text, p_pay text, p_at timestamptz, p_amount integer) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('kind', p_kind, 'paymentId', p_pay, 'paidAt', p_at, 'periodStart', p_at, 'periodEnd', p_at + interval '30 days',
    'invoice', jsonb_build_object('razorpayInvoiceId', 'inv_' || p_pay, 'invoiceNumber', 'INV-' || p_pay, 'amount', p_amount,
      'currency', 'INR', 'status', 'paid', 'paidAt', p_at, 'description', 'Test plan'));
$$;

CREATE FUNCTION pg_temp.eq(p_name text, p_got text, p_want text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results VALUES (p_name, p_got IS NOT DISTINCT FROM p_want, 'got ' || COALESCE(p_got, 'null'));
$$;

-- "plan/credits/ledger rows" for a user: one value that shows any unwanted change.
CREATE FUNCTION pg_temp.state(p_user uuid) RETURNS text LANGUAGE sql AS $$
  SELECT plan || '/' || token_bank || '/' || (SELECT count(*) FROM public.token_ledger WHERE user_id = p_user)
  FROM public.users_profile WHERE id = p_user;
$$;

-- Calls the function as a database role. Returns the result or the error code.
CREATE FUNCTION pg_temp.call_as(p_role text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE 'SELECT public.apply_payment_event($1, ''test.event'', NULL, ''payment'', ''{}''::jsonb,
      ''{"kind":"ignore","reason":"test"}''::jsonb, NULL, NULL, NULL, ''{}''::uuid[])' INTO r USING 'evt_paytest_role_' || p_role;
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE; END;
  RESET ROLE;
  RETURN r;
END $$;

DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-00000000001a';
  b uuid := '00000000-0000-4000-8000-00000000001b';
  s1 uuid := '00000000-0000-4000-8000-0000000000a1';
  s2 uuid := '00000000-0000-4000-8000-0000000000a2';
  s3 uuid := '00000000-0000-4000-8000-0000000000b1';
  t1 timestamptz := now() - interval '31 days';
  t2 timestamptz := now() - interval '1 day';
  act jsonb;
BEGIN
  -- Who may call it (42501 = permission denied).
  PERFORM pg_temp.eq('anon cannot call', pg_temp.call_as('anon'), '42501');
  PERFORM pg_temp.eq('authenticated cannot call', pg_temp.call_as('authenticated'), '42501');
  PERFORM pg_temp.eq('service_role can call', pg_temp.call_as('service_role'), 'applied');

  -- Activate: the monthly credits (10000) are added to the 100 held, up to the cap (new pricing).
  act := pg_temp.paid('activate', 'pay_paytest_1', t1, 99900);
  PERFORM pg_temp.eq('activate applied', pg_temp.apply('evt_paytest_1', act, s1, 'pending', NULL), 'applied');
  PERFORM pg_temp.eq('activate gives plan and credits once', pg_temp.state(a), 'essential/10100/1');
  PERFORM pg_temp.eq('activate updates the subscription', (SELECT status || '/' || razorpay_payment_id || '/' || (paid_at = t1)
    || '/' || (current_period_end = t1 + interval '30 days') || '/' || previous_plan FROM public.subscriptions WHERE id = s1), 'active/pay_paytest_1/true/true/free');
  PERFORM pg_temp.eq('activate saves the invoice', (SELECT status || '/' || amount || '/' || plan || '/' || jsonb_array_length(line_items)
    FROM public.invoices WHERE razorpay_invoice_id = 'inv_pay_paytest_1'), 'paid/99900/essential/1');

  -- The same event again, both as first decided and as decided from the new state.
  PERFORM pg_temp.eq('same event is a duplicate', pg_temp.apply('evt_paytest_1', act, s1, 'pending', NULL), 'duplicate');
  PERFORM pg_temp.eq('same event is a duplicate with fresh state', pg_temp.apply('evt_paytest_1', act, s1, 'active', 'pay_paytest_1'), 'duplicate');
  PERFORM pg_temp.eq('duplicate adds nothing', pg_temp.state(a), 'essential/10100/1');

  -- Another event for the same payment. The second call forces a grant past the caller's own check.
  PERFORM pg_temp.eq('other event for a paid payment is recorded',
    pg_temp.apply('evt_paytest_1b', '{"kind":"ignore","reason":"payment_already_applied"}', s1, 'active', 'pay_paytest_1'), 'applied');
  PERFORM pg_temp.eq('forced second grant is refused',
    left(pg_temp.apply('evt_paytest_1c', act, s1, 'active', 'pay_paytest_1'), 11), 'error 23505');
  PERFORM pg_temp.eq('forced second renew is refused', left(pg_temp.apply('evt_paytest_1c',
    pg_temp.paid('renew', 'pay_paytest_1', t1, 99900), s1, 'active', 'pay_paytest_1'), 11), 'error 23505');
  PERFORM pg_temp.eq('same payment adds no second credit', pg_temp.state(a), 'essential/10100/1');

  -- Renew: every new payment adds the monthly credits (10000), also after a 28-day month.
  UPDATE public.users_profile SET last_monthly_reset = now() - interval '28 days', tokens_used_this_month = 700 WHERE id = a;
  PERFORM pg_temp.eq('renew applied', pg_temp.apply('evt_paytest_2', pg_temp.paid('renew', 'pay_paytest_2', t2, 99900), s1, 'active', 'pay_paytest_1'), 'applied');
  PERFORM pg_temp.eq('renew adds the monthly credits', pg_temp.state(a), 'essential/20100/2');
  PERFORM pg_temp.eq('renew starts a new month', (SELECT tokens_used_this_month || '/' || (last_monthly_reset = now())
    FROM public.users_profile WHERE id = a), '0/true');
  PERFORM pg_temp.eq('renew writes the credit change', (SELECT tokens_delta || '/' || balance_after || '/' || plan
    FROM public.token_ledger WHERE user_id = a AND source = 'monthly_reset'), '10000/20100/essential');
  PERFORM pg_temp.eq('renew repeated is a duplicate', pg_temp.apply('evt_paytest_2', pg_temp.paid('renew', 'pay_paytest_2', t2, 99900), s1, 'active', 'pay_paytest_2'), 'duplicate');
  PERFORM pg_temp.eq('renew repeated adds nothing', pg_temp.state(a), 'essential/20100/2');
  PERFORM pg_temp.eq('renew payment under a new event is refused', left(pg_temp.apply('evt_paytest_2c',
    pg_temp.paid('renew', 'pay_paytest_2', t2, 99900), s1, 'active', 'pay_paytest_2'), 11), 'error 23505');
  PERFORM pg_temp.eq('refused renew adds nothing', pg_temp.state(a), 'essential/20100/2');
  -- Another payment that arrives late is still a paid month.
  PERFORM pg_temp.eq('late renewal is applied', pg_temp.apply('evt_paytest_2b',
    pg_temp.paid('renew', 'pay_paytest_old', t2 - interval '10 days', 99900), s1, 'active', 'pay_paytest_2'), 'applied');
  PERFORM pg_temp.eq('late renewal does not move the dates back', (SELECT razorpay_payment_id || '/' || (paid_at = t2) || '/'
    || (current_period_start = t2) || '/' || (current_period_end = t2 + interval '30 days') FROM public.subscriptions WHERE id = s1), 'pay_paytest_2/true/true/true');
  PERFORM pg_temp.eq('credits after all renewals', pg_temp.state(a), 'essential/30000/3');

  -- Pause and resume.
  PERFORM pg_temp.eq('pause applied', pg_temp.apply('evt_paytest_p', '{"kind":"set_status","status":"paused"}', s1, 'active', 'pay_paytest_2'), 'applied');
  PERFORM pg_temp.eq('pause saved', (SELECT status FROM public.subscriptions WHERE id = s1), 'paused');
  PERFORM pg_temp.eq('resume applied', pg_temp.apply('evt_paytest_r', '{"kind":"set_status","status":"active"}', s1, 'paused', 'pay_paytest_2'), 'applied');

  -- A failed payment is counted, and the order stays payable.
  PERFORM pg_temp.eq('failed payment applied', pg_temp.apply('evt_paytest_f', '{"kind":"payment_failed","invoice":{"razorpayInvoiceId":null,
    "invoiceNumber":"INV-FAILED-paytest","amount":499900,"currency":"INR","status":"failed","paidAt":null,"metadata":{"error_code":"X"}}}', s2, 'pending', NULL, ARRAY[s1]), 'applied');
  PERFORM pg_temp.eq('failed payment keeps the order pending', (SELECT s.status || '/' || s.retry_count || '/' || i.status || '/' || (i.metadata->>'error_code')
    FROM public.subscriptions s JOIN public.invoices i ON i.subscription_id = s.id WHERE s.id = s2), 'pending/1/failed/X');

  -- Stale state: the caller's view of status, payment or other plans is out of date.
  act := pg_temp.paid('activate', 'pay_paytest_3', now(), 499900);
  PERFORM pg_temp.eq('stale status raised', pg_temp.apply('evt_paytest_3', act, s2, 'active', NULL, ARRAY[s1]), 'error P0001 stale_state');
  PERFORM pg_temp.eq('stale payment raised', pg_temp.apply('evt_paytest_3', act, s2, 'pending', 'pay_x', ARRAY[s1]), 'error P0001 stale_state');
  PERFORM pg_temp.eq('stale other plans raised', pg_temp.apply('evt_paytest_3', act, s2, 'pending', NULL), 'error P0001 stale_state');
  PERFORM pg_temp.eq('stale event is not saved, so it can be sent again',
    (SELECT count(*)::text FROM public.payment_events WHERE event_id = 'evt_paytest_3'), '0');
  PERFORM pg_temp.eq('stale changes nothing', pg_temp.state(a), 'essential/30000/3');

  -- Upgrade, then the old plan's cancellation arrives.
  PERFORM pg_temp.eq('upgrade applied', pg_temp.apply('evt_paytest_3', act, s2, 'pending', NULL, ARRAY[s1]), 'applied');
  PERFORM pg_temp.eq('upgrade gives plan and credits', pg_temp.state(a), 'ultimate/120000/4');
  PERFORM pg_temp.eq('old plan is replaced and waits for provider cancel',
    (SELECT status || '/' || gateway_cancel_pending FROM public.subscriptions WHERE id = s1), 'cancelled/true');
  PERFORM pg_temp.eq('old plan cancel recorded',
    pg_temp.apply('evt_paytest_4', '{"kind":"ignore","reason":"already_ended"}', s1, 'cancelled', 'pay_paytest_2', ARRAY[s2]), 'applied');
  PERFORM pg_temp.eq('old plan cancel with a wrong downgrade flag',
    pg_temp.apply('evt_paytest_4b', '{"kind":"end","status":"cancelled","downgrade":true}', s1, 'cancelled', 'pay_paytest_2', ARRAY[s2]), 'applied');
  PERFORM pg_temp.eq('old plan cancel does not downgrade', pg_temp.state(a), 'ultimate/120000/4');
  PERFORM pg_temp.eq('new plan is still active', (SELECT status FROM public.subscriptions WHERE id = s2), 'active');

  -- The current plan ends.
  PERFORM pg_temp.eq('end applied', pg_temp.apply('evt_paytest_5', '{"kind":"end","status":"cancelled","downgrade":true}', s2, 'active', 'pay_paytest_3'), 'applied');
  PERFORM pg_temp.eq('end moves the user to free', pg_temp.state(a), 'free/150/5');
  PERFORM pg_temp.eq('end writes the real credit change', (SELECT tokens_delta::text FROM public.token_ledger
    WHERE user_id = a AND source = 'admin_adjustment'), '-179850');
  PERFORM pg_temp.eq('end saves the status', (SELECT status || '/' || (cancelled_at IS NOT NULL) FROM public.subscriptions WHERE id = s2), 'cancelled/true');

  PERFORM pg_temp.eq('token function closed to app users', has_function_privilege('authenticated', 'public.monthly_token_reset(uuid)', 'EXECUTE')
    || '/' || has_function_privilege('anon', 'public.monthly_token_reset(uuid)', 'EXECUTE')
    || '/' || has_function_privilege('service_role', 'public.monthly_token_reset(uuid)', 'EXECUTE'), 'false/false/true');

  -- A rejected event can be sent again after a repair.
  PERFORM pg_temp.eq('reject recorded', pg_temp.apply('evt_paytest_6', '{"kind":"reject","reason":"amount_mismatch"}', s3, 'pending', NULL), 'applied');
  PERFORM pg_temp.eq('reject gives nothing', pg_temp.state(b), 'free/100/0');
  PERFORM pg_temp.eq('reject keeps its reason', (SELECT outcome || '/' || reason FROM public.payment_events WHERE event_id = 'evt_paytest_6'), 'rejected/amount_mismatch');
  act := pg_temp.paid('activate', 'pay_paytest_6', now(), 249900);
  PERFORM pg_temp.eq('repaired resend applied', pg_temp.apply('evt_paytest_6', act, s3, 'pending', NULL), 'applied');
  PERFORM pg_temp.eq('repaired resend gives credits', pg_temp.state(b), 'premium/30100/1');
  PERFORM pg_temp.eq('repaired event is marked applied', (SELECT outcome || '/' || COALESCE(reason, 'none') || '/' || granted_payment_id
    FROM public.payment_events WHERE event_id = 'evt_paytest_6'), 'applied/none/pay_paytest_6');
  PERFORM pg_temp.eq('third delivery is a duplicate', pg_temp.apply('evt_paytest_6', act, s3, 'active', 'pay_paytest_6'), 'duplicate');
  PERFORM pg_temp.eq('third delivery adds nothing', pg_temp.state(b), 'premium/30100/1');

  -- An invoice event that arrives late cannot make a paid invoice unpaid.
  PERFORM pg_temp.eq('invoice update applied', pg_temp.apply('evt_paytest_7', '{"kind":"invoice","invoice":{"razorpayInvoiceId":"inv_pay_paytest_6",
    "invoiceNumber":"INV-x","amount":249900,"currency":"INR","status":"issued","paidAt":null,"downloadUrl":"https://pay.example/i"}}', s3, 'active', 'pay_paytest_6'), 'applied');
  PERFORM pg_temp.eq('paid invoice stays paid', (SELECT status || '/' || (paid_at IS NOT NULL) || '/' || download_url
    FROM public.invoices WHERE razorpay_invoice_id = 'inv_pay_paytest_6'), 'paid/true/https://pay.example/i');

  PERFORM pg_temp.eq('unknown action refused', pg_temp.apply('evt_paytest_8', '{"kind":"other"}', s3, 'active', 'pay_paytest_6'), 'error P0001 Unknown payment action');

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', left(detail, 90)) ORDER BY ok, name) FROM t_results);
END $$;
