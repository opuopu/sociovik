-- Tests for 20261224140000_emails_invoices.sql: invoice numbers, owner-only reading, and send-once account emails.
-- Always ends by raising an exception that carries the results, so nothing is ever saved.
CREATE TEMP TABLE t_results (n serial, name text, ok boolean, detail text);
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || p)::uuid $$;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;
CREATE FUNCTION pg_temp.check_(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO t_results (name, ok, detail) VALUES (p_name, coalesce(p_ok, false), CASE WHEN p_ok THEN '' ELSE coalesce(p_detail, 'null') END) $$;

-- 2a payer, 2b other payer, 2c on trial (ends in 2 days), 2d new sign-up without a confirmed address, 2e old account
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role, created_at) VALUES
  (pg_temp.u('2a'), 'Payer@inv.example', now(), 'authenticated', 'authenticated', now()),
  (pg_temp.u('2b'), 'other@inv.example', now(), 'authenticated', 'authenticated', now()),
  (pg_temp.u('2c'), 'trial@inv.example', now(), 'authenticated', 'authenticated', now()),
  (pg_temp.u('2d'), 'unconfirmed@inv.example', NULL, 'authenticated', 'authenticated', now()),
  (pg_temp.u('2e'), 'old@inv.example', now(), 'authenticated', 'authenticated', now() - interval '30 days');
INSERT INTO public.users_profile (id, email) SELECT id, email FROM auth.users WHERE email LIKE '%@inv.example' ON CONFLICT (id) DO NOTHING;
UPDATE public.users_profile SET plan = 'free', is_admin = false, full_name = 'Asha Rao', trial_ends_at = now() - interval '1 day'
WHERE id IN (pg_temp.u('2a'), pg_temp.u('2b'), pg_temp.u('2d'), pg_temp.u('2e'));
UPDATE public.users_profile SET plan = 'free', is_admin = false, trial_plan = 'essential', trial_ends_at = now() + interval '2 days' WHERE id = pg_temp.u('2c');

INSERT INTO public.subscriptions (id, user_id, plan, status, amount, currency, billing_cycle, razorpay_order_id, razorpay_payment_id,
  current_period_start, current_period_end) VALUES
  (pg_temp.u('a1'), pg_temp.u('2a'), 'essential', 'active', 159900, 'INR', 'monthly', 'order_inv_1', 'pay_inv_1', now(), now() + interval '30 days'),
  (pg_temp.u('a2'), pg_temp.u('2b'), 'premium', 'active', 3838800, 'INR', 'yearly', 'order_inv_2', 'pay_inv_2', now(), now() + interval '365 days'),
  (pg_temp.u('a3'), pg_temp.u('2b'), 'ultimate', 'pending', 859900, 'INR', 'monthly', 'order_inv_3', NULL, NULL, NULL);
INSERT INTO public.payment_events (event_id, event_type, entity_id, entity_type, payload, outcome, granted_payment_id) VALUES
  ('evt_inv_1', 'payment.captured', 'pay_inv_1', 'payment', '{}', 'applied', 'pay_inv_1'),
  ('evt_inv_2', 'payment.captured', 'pay_inv_2', 'payment', '{}', 'applied', 'pay_inv_2'),
  ('evt_inv_4', 'payment.captured', 'pay_inv_4', 'payment', '{}', 'applied', 'pay_inv_4'),
  ('evt_inv_r', 'payment.captured', 'pay_inv_r', 'payment', '{}', 'rejected', NULL);
INSERT INTO public.invoices (user_id, subscription_id, invoice_number, plan, amount, currency, status) VALUES
  (pg_temp.u('2b'), pg_temp.u('a3'), 'INV-FAILED-pay_inv_f', 'ultimate', 859900, 'INR', 'failed'),
  (pg_temp.u('2b'), pg_temp.u('a3'), 'INV-FAILED-pay_inv_f', 'ultimate', 859900, 'INR', 'failed'),
  (pg_temp.u('2a'), pg_temp.u('a1'), 'INV-FAILED-pay_inv_old', 'essential', 159900, 'INR', 'failed'); -- its order was paid later

DO $$
DECLARE
  a uuid := pg_temp.u('2a'); b uuid := pg_temp.u('2b'); c uuid := pg_temp.u('2c');
  i1 uuid; i1b uuid; i2 uuid; i4 uuid; r text; n bigint; v_fy text := public.invoice_financial_year(now());
  base integer; j jsonb; due jsonb; t timestamptz := now() - interval '1 minute';
BEGIN
  -- ── Financial year ──
  PERFORM pg_temp.check_('financial year: December', public.invoice_financial_year('2026-12-24T00:00:00Z') = '2026-27');
  PERFORM pg_temp.check_('financial year: last second of 31 March, India time', public.invoice_financial_year('2027-03-31T18:29:59Z') = '2026-27');
  PERFORM pg_temp.check_('financial year: first second of 1 April, India time', public.invoice_financial_year('2027-03-31T18:30:00Z') = '2027-28');
  PERFORM pg_temp.check_('financial year: January belongs to the year before', public.invoice_financial_year('2027-01-15T00:00:00Z') = '2026-27');

  -- ── Numbering: consecutive, once per paid payment ──
  SELECT COALESCE((SELECT last_no FROM tax_invoice_counters WHERE tax_invoice_counters.fy = v_fy), 0) INTO base;
  i1 := public.issue_tax_invoice('pay_inv_1', pg_temp.u('a1'), t);
  i1b := public.issue_tax_invoice('pay_inv_1', pg_temp.u('a1'), t + interval '1 hour');
  i2 := public.issue_tax_invoice('pay_inv_2', pg_temp.u('a2'), t, now(), now() + interval '365 days');
  PERFORM pg_temp.check_('a paid payment gets an invoice', i1 IS NOT NULL);
  PERFORM pg_temp.check_('asking again gives the same invoice and no new number', i1b = i1
    AND (SELECT last_no FROM tax_invoice_counters WHERE tax_invoice_counters.fy = v_fy) = base + 2);
  PERFORM pg_temp.check_('numbers are consecutive', (SELECT seq FROM tax_invoices WHERE id = i1) = base + 1
    AND (SELECT seq FROM tax_invoices WHERE id = i2) = base + 2, (SELECT string_agg(seq::text, ',') FROM tax_invoices WHERE id IN (i1, i2)));
  PERFORM pg_temp.check_('number format', (SELECT invoice_number FROM tax_invoices WHERE id = i1)
    = 'SV/' || v_fy || '/' || CASE WHEN base + 1 < 10000 THEN lpad((base + 1)::text, 4, '0') ELSE (base + 1)::text END,
    (SELECT invoice_number FROM tax_invoices WHERE id = i1));
  PERFORM pg_temp.check_('amount, plan and buyer come from our own records', (SELECT amount = 159900 AND currency = 'INR' AND plan = 'essential'
    AND billing_cycle = 'monthly' AND buyer_email = 'Payer@inv.example' AND buyer_name = 'Asha Rao' AND user_id = a FROM tax_invoices WHERE id = i1));
  PERFORM pg_temp.check_('period: the subscription''s own when this is its latest payment',
    (SELECT period_end - period_start = interval '30 days' FROM tax_invoices WHERE id = i1));
  PERFORM pg_temp.check_('period: the one given', (SELECT period_end - period_start = interval '365 days' FROM tax_invoices WHERE id = i2));

  PERFORM pg_temp.check_('no invoice for a payment that gave no plan', public.issue_tax_invoice('pay_inv_none', pg_temp.u('a1'), t) IS NULL);
  PERFORM pg_temp.check_('no invoice for a rejected payment', public.issue_tax_invoice('pay_inv_r', pg_temp.u('a1'), t) IS NULL);
  PERFORM pg_temp.check_('no invoice for an unknown subscription', public.issue_tax_invoice('pay_inv_4', pg_temp.u('ff'), t) IS NULL);
  PERFORM pg_temp.check_('refused calls take no number', (SELECT last_no FROM tax_invoice_counters WHERE tax_invoice_counters.fy = v_fy) = base + 2);
  -- An older payment of a subscription (not its latest): one interval from the payment.
  i4 := public.issue_tax_invoice('pay_inv_4', pg_temp.u('a2'), t);
  PERFORM pg_temp.check_('period: one interval when nothing else is known', (SELECT seq = base + 3 AND period_start = t
    AND period_end = t + interval '365 days' FROM tax_invoices WHERE id = i4));
  BEGIN
    INSERT INTO tax_invoices (user_id, payment_id, fy, seq, invoice_number, plan, billing_cycle, amount, currency, paid_at, period_start, period_end, buyer_email)
    VALUES (a, 'pay_inv_dup', v_fy, base + 1, 'SV/dup', 'essential', 'monthly', 1, 'INR', now(), now(), now(), 'x@inv.example');
    r := 'allowed';
  EXCEPTION WHEN unique_violation THEN r := 'refused'; END;
  PERFORM pg_temp.check_('a number cannot be used twice', r = 'refused', r);

  -- ── Reading: only the owner ──
  PERFORM pg_temp.as_user('2a');
  SELECT count(*) INTO n FROM tax_invoices WHERE id IN (i1, i2, i4);
  RESET ROLE; PERFORM pg_temp.check_('owner sees only their own invoice', n = 1, n::text);
  PERFORM pg_temp.as_user('2b');
  SELECT count(*) INTO n FROM tax_invoices WHERE id = i1;
  RESET ROLE; PERFORM pg_temp.check_('another user cannot read it', n = 0, n::text);
  PERFORM pg_temp.as_user('2a');
  BEGIN UPDATE tax_invoices SET amount = 1 WHERE id = i1; r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('owner cannot change an invoice', r = 'denied', r);
  PERFORM pg_temp.as_user('2a');
  BEGIN DELETE FROM tax_invoices WHERE id = i1; r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('owner cannot delete an invoice', r = 'denied', r);
  PERFORM pg_temp.as_user('2a');
  BEGIN
    INSERT INTO tax_invoices (user_id, payment_id, fy, seq, invoice_number, plan, billing_cycle, amount, currency, paid_at, period_start, period_end, buyer_email)
    VALUES (a, 'pay_inv_fake', v_fy, 999999, 'SV/fake', 'ultimate', 'yearly', 1, 'INR', now(), now(), now(), 'x@inv.example');
    r := 'allowed';
  EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('a user cannot make an invoice', r = 'denied', r);
  PERFORM pg_temp.as_user('2a');
  BEGIN PERFORM 1 FROM tax_invoice_counters; r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('a user cannot read the counters', r = 'denied', r);
  PERFORM pg_temp.as_user('2a');
  BEGIN PERFORM public.issue_tax_invoice('pay_inv_4', pg_temp.u('a1'), now()); r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('a user cannot issue an invoice', r = 'denied', r);
  PERFORM pg_temp.as_user('2a');
  BEGIN PERFORM public.claim_account_email(b, 'welcome', 'x'); r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('a user cannot claim an email', r = 'denied', r);
  PERFORM pg_temp.as_user('2a');
  BEGIN PERFORM public.due_account_emails(10); r := 'allowed'; EXCEPTION WHEN insufficient_privilege THEN r := 'denied'; END;
  RESET ROLE; PERFORM pg_temp.check_('a user cannot list due emails', r = 'denied', r);

  -- ── Due account emails ──
  due := public.due_account_emails(500);
  PERFORM pg_temp.check_('receipt is due for each new invoice', (SELECT count(*) FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'payment_receipt' AND e->>'key' IN ('pay_inv_1', 'pay_inv_2', 'pay_inv_4')) = 3);
  PERFORM pg_temp.check_('receipt names the invoice and its owner', EXISTS (SELECT 1 FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'payment_receipt' AND e->>'key' = 'pay_inv_1' AND (e->>'invoice_id')::uuid = i1 AND (e->>'user_id')::uuid = a));
  PERFORM pg_temp.check_('failed payment: once, though two rows exist', (SELECT count(*) FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'payment_failed' AND e->>'key' = 'pay_inv_f' AND (e->>'user_id')::uuid = b AND (e->>'amount')::integer = 859900) = 1);
  PERFORM pg_temp.check_('failed payment: not when the order was paid later', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(due) e
    WHERE e->>'key' = 'pay_inv_old'));
  PERFORM pg_temp.check_('welcome: confirmed new sign-ups', (SELECT count(*) FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'welcome' AND (e->>'user_id')::uuid IN (a, b, c)) = 3);
  PERFORM pg_temp.check_('welcome: not before the address is confirmed, not for old accounts', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'welcome' AND (e->>'user_id')::uuid IN (pg_temp.u('2d'), pg_temp.u('2e'))));
  PERFORM pg_temp.check_('trial ending: the user whose trial ends within 3 days', (SELECT count(*) FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'trial_ending' AND (e->>'user_id')::uuid = c) = 1);
  PERFORM pg_temp.check_('trial ending: not for ended trials or payers', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(due) e
    WHERE e->>'kind' = 'trial_ending' AND (e->>'user_id')::uuid IN (a, b, pg_temp.u('2e'))));
  PERFORM pg_temp.check_('the limit is kept', jsonb_array_length(public.due_account_emails(2)) = 2);

  -- ── Claims: once, to the user's own address ──
  j := public.claim_account_email(a, 'payment_receipt', 'pay_inv_1');
  PERFORM pg_temp.check_('claim goes to the sign-in address', j->>'state' = 'claimed' AND j->>'recipient' = 'payer@inv.example', j::text);
  PERFORM pg_temp.check_('claim has no workspace and no unsubscribe token', (SELECT workspace_id IS NULL AND unsubscribe_hash IS NULL
    AND kind = 'payment_receipt' AND status = 'sending' FROM email_sends WHERE id = (j->>'id')::uuid));
  PERFORM pg_temp.check_('second claim is a duplicate', public.claim_account_email(a, 'payment_receipt', 'pay_inv_1')->>'state' = 'duplicate');
  PERFORM pg_temp.check_('a claimed receipt is not due again', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.due_account_emails(500)) e
    WHERE e->>'kind' = 'payment_receipt' AND e->>'key' = 'pay_inv_1'));
  -- The email service refused: the claim is released and the email is due again.
  PERFORM public.finish_email_send((j->>'id')::uuid, 'released');
  PERFORM pg_temp.check_('a released receipt is due again', EXISTS (SELECT 1 FROM jsonb_array_elements(public.due_account_emails(500)) e
    WHERE e->>'kind' = 'payment_receipt' AND e->>'key' = 'pay_inv_1'));
  j := public.claim_account_email(a, 'payment_receipt', 'pay_inv_1');
  PERFORM public.finish_email_send((j->>'id')::uuid, 'sent', 're_1');
  PERFORM pg_temp.check_('a sent receipt stays sent', public.claim_account_email(a, 'payment_receipt', 'pay_inv_1')->>'state' = 'duplicate');

  PERFORM pg_temp.check_('welcome is claimed once per user', public.claim_account_email(c, 'welcome', c::text)->>'state' = 'claimed'
    AND public.claim_account_email(c, 'welcome', c::text)->>'state' = 'duplicate');
  PERFORM pg_temp.check_('other kinds are refused', public.claim_account_email(a, 'invitation', 'x')->>'state' = 'invalid'
    AND public.claim_account_email(a, 'welcome', '')->>'state' = 'invalid');
  PERFORM pg_temp.check_('no claim without a confirmed address', public.claim_account_email(pg_temp.u('2d'), 'welcome', 'x')->>'state' = 'invalid'
    AND public.claim_account_email(pg_temp.u('ff'), 'welcome', 'x')->>'state' = 'invalid');
  FOR k IN 1..12 LOOP PERFORM public.claim_account_email(b, 'payment_failed', 'flood_' || k); END LOOP;
  PERFORM pg_temp.check_('at most 10 account emails per person in 24 hours',
    (SELECT count(*) FROM email_sends WHERE recipient = 'other@inv.example' AND workspace_id IS NULL) = 10
    AND public.claim_account_email(b, 'payment_failed', 'flood_13')->>'state' = 'limit');

  BEGIN
    INSERT INTO email_sends (workspace_id, kind, dedupe_key, recipient) VALUES (NULL, 'invitation', 'inv_test_no_ws', 'x@inv.example');
    r := 'allowed';
  EXCEPTION WHEN check_violation THEN r := 'refused'; END;
  PERFORM pg_temp.check_('workspace emails still need a workspace', r = 'refused', r);
  PERFORM pg_temp.as_user('2a');
  SELECT count(*) INTO n FROM email_sends WHERE workspace_id IS NULL;
  RESET ROLE; PERFORM pg_temp.check_('account emails are not shown in any workspace log', n = 0, n::text);

  RAISE EXCEPTION 'TEST_RESULTS %', (SELECT json_agg(json_build_object('n', name, 'ok', ok, 'd', detail) ORDER BY ok, t_results.name) FROM t_results);
END $$;
