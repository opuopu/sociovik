/*
  # Account emails and tax invoices

  - tax_invoices: one row per paid payment, numbered without gaps inside a financial
    year (April to March, India time), e.g. SV/2026-27/0001. A payment gets its number
    once; asking again returns the same invoice. Only the owner can read a row.
  - Account emails: welcome, trial ends in 3 days, payment receipt (with the PDF invoice),
    payment failed. They go to the user's own sign-in address and use the same
    claim-first rule as every other email (email_sends.dedupe_key), so none is sent twice.
  - The hourly email job now also runs when one of these emails is due.

  Prices include GST, so an invoice shows the tax inside the amount paid. The split is
  worked out in supabase/functions/_shared/invoice.ts when the PDF is built.

  Apply this BEFORE deploying send-email, razorpay-webhook and razorpay-payments.
*/

-- ── 1. Tax invoices ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tax_invoice_counters (
  fy      text PRIMARY KEY CHECK (fy ~ '^\d{4}-\d{2}$'),
  last_no integer NOT NULL CHECK (last_no >= 0)
);

CREATE TABLE IF NOT EXISTS public.tax_invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept when the account is deleted: the invoice stays in the books, and nobody can read it in the app.
  user_id         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  payment_id      text NOT NULL UNIQUE,
  fy              text NOT NULL REFERENCES public.tax_invoice_counters(fy),
  seq             integer NOT NULL CHECK (seq > 0),
  invoice_number  text NOT NULL UNIQUE,
  issued_at       timestamptz NOT NULL DEFAULT now(),
  plan            text NOT NULL,
  billing_cycle   text NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly')),
  -- What was paid, in paise, GST included.
  amount          integer NOT NULL CHECK (amount > 0),
  currency        text NOT NULL CHECK (currency = 'INR'),
  paid_at         timestamptz NOT NULL,
  period_start    timestamptz NOT NULL,
  period_end      timestamptz NOT NULL,
  -- The buyer as known on the day of issue. A later change of name does not change an old invoice.
  buyer_name      text,
  buyer_email     text NOT NULL,
  buyer_state     text,
  buyer_gstin     text,
  UNIQUE (fy, seq)
);
CREATE INDEX IF NOT EXISTS tax_invoices_user_idx ON public.tax_invoices (user_id, issued_at DESC);

ALTER TABLE public.tax_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_invoice_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_invoices, public.tax_invoice_counters FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.tax_invoices, public.tax_invoice_counters TO service_role;
GRANT SELECT ON public.tax_invoices TO authenticated;
DROP POLICY IF EXISTS ti_select_own ON public.tax_invoices;
CREATE POLICY ti_select_own ON public.tax_invoices FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Financial year of a moment in India time: 2026-27 runs from 1 April 2026 to 31 March 2027.
CREATE OR REPLACE FUNCTION public.invoice_financial_year(p_at timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT y::text || '-' || lpad(((y + 1) % 100)::text, 2, '0')
  FROM (SELECT (extract(year FROM (p_at AT TIME ZONE 'Asia/Kolkata') - interval '3 months'))::integer AS y) x;
$$;

-- Gives a paid payment its invoice, once. Returns the invoice id, or NULL when the
-- payment is not one that gave a plan (so nobody gets an invoice for an unpaid order).
-- The number is taken in the same transaction as the row, so numbers have no gaps.
-- When the period is not given: the subscription's own period if this is its latest
-- payment, otherwise one billing interval from the payment.
CREATE OR REPLACE FUNCTION public.issue_tax_invoice(
  p_payment_id text, p_subscription_id uuid, p_paid_at timestamptz,
  p_period_start timestamptz DEFAULT NULL, p_period_end timestamptz DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_id uuid; v_sub subscriptions%ROWTYPE; v_email text; v_name text;
  v_cycle text; v_fy text; v_seq integer; v_start timestamptz; v_end timestamptz;
BEGIN
  IF COALESCE(p_payment_id, '') = '' OR p_subscription_id IS NULL OR p_paid_at IS NULL THEN RETURN NULL; END IF;
  -- Two calls for one payment wait here, so the second one finds the invoice of the first.
  PERFORM pg_advisory_xact_lock(hashtextextended('tax_invoice:' || p_payment_id, 0));
  SELECT id INTO v_id FROM tax_invoices WHERE payment_id = p_payment_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF NOT EXISTS (SELECT 1 FROM payment_events WHERE granted_payment_id = p_payment_id AND outcome = 'applied') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_sub FROM subscriptions WHERE id = p_subscription_id;
  IF NOT FOUND OR COALESCE(v_sub.amount, 0) <= 0 OR v_sub.currency IS DISTINCT FROM 'INR' THEN RETURN NULL; END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = v_sub.user_id;
  IF v_email IS NULL THEN RETURN NULL; END IF;
  SELECT NULLIF(btrim(full_name), '') INTO v_name FROM users_profile WHERE id = v_sub.user_id;

  v_cycle := CASE WHEN v_sub.billing_cycle = 'yearly' THEN 'yearly' ELSE 'monthly' END;
  IF p_period_start IS NOT NULL AND p_period_end IS NOT NULL AND p_period_end > p_period_start THEN
    v_start := p_period_start; v_end := p_period_end;
  ELSIF v_sub.razorpay_payment_id = p_payment_id AND v_sub.current_period_end > v_sub.current_period_start THEN
    v_start := v_sub.current_period_start; v_end := v_sub.current_period_end;
  ELSE
    v_start := p_paid_at;
    v_end := p_paid_at + CASE WHEN v_cycle = 'yearly' THEN interval '365 days' ELSE interval '30 days' END;
  END IF;

  v_fy := public.invoice_financial_year(now());
  INSERT INTO tax_invoice_counters AS c (fy, last_no) VALUES (v_fy, 1)
  ON CONFLICT (fy) DO UPDATE SET last_no = c.last_no + 1
  RETURNING last_no INTO v_seq;

  INSERT INTO tax_invoices (user_id, subscription_id, payment_id, fy, seq, invoice_number, plan, billing_cycle,
    amount, currency, paid_at, period_start, period_end, buyer_name, buyer_email)
  VALUES (v_sub.user_id, v_sub.id, p_payment_id, v_fy, v_seq,
    'SV/' || v_fy || '/' || CASE WHEN v_seq < 10000 THEN lpad(v_seq::text, 4, '0') ELSE v_seq::text END,
    v_sub.plan, v_cycle, v_sub.amount, 'INR', p_paid_at, v_start, v_end, left(v_name, 120), v_email)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ── 2. Account emails in the send log ─────────────────────────────────
-- These emails belong to a person, not to a workspace.
ALTER TABLE public.email_sends ALTER COLUMN workspace_id DROP NOT NULL;
ALTER TABLE public.email_sends DROP CONSTRAINT IF EXISTS email_sends_kind_check;
ALTER TABLE public.email_sends ADD CONSTRAINT email_sends_kind_check
  CHECK (kind IN ('invitation', 'review_campaign', 'scheduled_report', 'notification',
    'welcome', 'trial_ending', 'payment_receipt', 'payment_failed'));
ALTER TABLE public.email_sends DROP CONSTRAINT IF EXISTS email_sends_workspace_check;
ALTER TABLE public.email_sends ADD CONSTRAINT email_sends_workspace_check
  CHECK (workspace_id IS NOT NULL OR kind IN ('welcome', 'trial_ending', 'payment_receipt', 'payment_failed'));

-- Claims one account email for the user's own sign-in address.
-- Returns state: claimed | duplicate | invalid | limit. The key is one per user, trial or payment.
CREATE OR REPLACE FUNCTION public.claim_account_email(p_user_id uuid, p_kind text, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_email text; v_dedupe text; v_id uuid;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('welcome', 'trial_ending', 'payment_receipt', 'payment_failed')
     OR COALESCE(p_key, '') = '' THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  SELECT lower(btrim(email)) INTO v_email FROM auth.users WHERE id = p_user_id AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL OR NOT public.is_sendable_email(v_email) THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  v_dedupe := p_kind || ':' || p_key;
  PERFORM pg_advisory_xact_lock(hashtextextended('account_email:' || p_user_id::text, 0));
  IF EXISTS (SELECT 1 FROM email_sends WHERE dedupe_key = v_dedupe) THEN RETURN jsonb_build_object('state', 'duplicate'); END IF;
  -- A safety stop: no person gets more than 10 account emails in 24 hours.
  IF (SELECT count(*) FROM email_sends WHERE workspace_id IS NULL AND recipient = v_email
      AND created_at > now() - interval '24 hours') >= 10 THEN
    RETURN jsonb_build_object('state', 'limit');
  END IF;
  INSERT INTO email_sends (workspace_id, kind, dedupe_key, recipient)
  VALUES (NULL, p_kind, v_dedupe, v_email)
  ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('state', 'duplicate'); END IF;
  RETURN jsonb_build_object('state', 'claimed', 'id', v_id, 'recipient', v_email, 'unsubscribe_token', NULL);
END $$;

-- The account emails that should go out now: [{kind, user_id, key, ...}]. Nothing is claimed here.
--   payment_receipt  an invoice of the last 7 days
--   payment_failed   a failed payment of the last 3 days whose order is still unpaid
--   welcome          confirmed sign-ups of the last 7 days (not people who joined before this feature)
--   trial_ending     a trial that ends within 3 days, once per trial end date
CREATE OR REPLACE FUNCTION public.due_account_emails(p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH due AS (
    (SELECT 1 AS ord, t.issued_at AS ts, jsonb_build_object('kind', 'payment_receipt', 'user_id', t.user_id, 'key', t.payment_id,
        'invoice_id', t.id) AS item
     FROM tax_invoices t
     WHERE t.user_id IS NOT NULL AND t.issued_at > now() - interval '7 days'
       AND NOT EXISTS (SELECT 1 FROM email_sends s WHERE s.dedupe_key = 'payment_receipt:' || t.payment_id)
     ORDER BY t.issued_at LIMIT greatest(p_limit, 1))
    UNION ALL
    (SELECT DISTINCT ON (f.key) 2, f.created_at, jsonb_build_object('kind', 'payment_failed', 'user_id', f.user_id, 'key', f.key,
        'name', f.full_name, 'plan', f.plan, 'billing_cycle', f.billing_cycle, 'amount', f.amount)
     FROM (SELECT substr(i.invoice_number, 12) AS key, i.user_id, i.created_at, p.full_name, s.plan, s.billing_cycle, s.amount
           FROM invoices i
           JOIN subscriptions s ON s.id = i.subscription_id AND s.status = 'pending'
           LEFT JOIN users_profile p ON p.id = i.user_id
           WHERE i.status = 'failed' AND i.invoice_number ~ '^INV-FAILED-.+' AND i.created_at > now() - interval '3 days') f
     WHERE NOT EXISTS (SELECT 1 FROM email_sends s WHERE s.dedupe_key = 'payment_failed:' || f.key)
     ORDER BY f.key, f.created_at LIMIT greatest(p_limit, 1))
    UNION ALL
    (SELECT 3, u.created_at, jsonb_build_object('kind', 'welcome', 'user_id', u.id, 'key', u.id::text,
        'name', p.full_name, 'trial_ends_at', p.trial_ends_at, 'trial_plan', p.trial_plan)
     FROM auth.users u JOIN users_profile p ON p.id = u.id
     WHERE u.email_confirmed_at IS NOT NULL
       AND u.created_at > greatest(now() - interval '7 days', timestamptz '2026-12-24 00:00:00+00')
       AND NOT EXISTS (SELECT 1 FROM email_sends s WHERE s.dedupe_key = 'welcome:' || u.id::text)
     ORDER BY u.created_at LIMIT greatest(p_limit, 1))
    UNION ALL
    (SELECT 4, p.trial_ends_at, jsonb_build_object('kind', 'trial_ending', 'user_id', p.id,
        'key', p.id::text || ':' || floor(extract(epoch FROM p.trial_ends_at))::bigint::text,
        'name', p.full_name, 'trial_ends_at', p.trial_ends_at, 'trial_plan', p.trial_plan)
     FROM users_profile p JOIN auth.users u ON u.id = p.id
     WHERE u.email_confirmed_at IS NOT NULL
       AND p.trial_ends_at > now() AND p.trial_ends_at <= now() + interval '3 days'
       AND NOT EXISTS (SELECT 1 FROM email_sends s
         WHERE s.dedupe_key = 'trial_ending:' || p.id::text || ':' || floor(extract(epoch FROM p.trial_ends_at))::bigint::text)
       -- Only people who are really on a trial: not payers, not team members under an owner's plan.
       AND public.plan_access_state(p.id)->>'state' = 'trial'
     ORDER BY p.trial_ends_at LIMIT greatest(p_limit, 1))
  )
  SELECT COALESCE(jsonb_agg(d.item ORDER BY d.ord, d.ts), '[]'::jsonb)
  FROM (SELECT * FROM due ORDER BY ord, ts LIMIT greatest(p_limit, 1)) d;
$$;

-- ── 3. Hourly cron: also runs for account emails ──────────────────────
CREATE OR REPLACE FUNCTION public.invoke_email_jobs()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_url text; v_secret text; v_request_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scheduled_reports WHERE is_active AND next_run_at <= now())
     AND NOT EXISTS (SELECT 1 FROM review_campaigns WHERE send_requested_by IS NOT NULL
       AND ((status = 'scheduled' AND scheduled_at <= now()) OR (status = 'active' AND send_started_at IS NOT NULL)))
     AND jsonb_array_length(public.due_account_emails(1)) = 0 THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'send_email_url' LIMIT 1;
  IF COALESCE(v_url, '') = '' THEN
    SELECT regexp_replace(decrypted_secret, '/scheduler/?$', '/send-email') INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'scheduler_url' AND decrypted_secret ~ '/scheduler/?$' LIMIT 1;
  END IF;
  IF COALESCE(v_url, '') = '' OR COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'invoke_email_jobs: Vault secrets scheduler_url and cron_secret must be set';
    RETURN NULL;
  END IF;
  SELECT net.http_post(
    url := v_url,
    body := '{"action":"run-due"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 150000
  ) INTO v_request_id;
  RETURN v_request_id;
END $$;

-- ── 4. Who may call what ──────────────────────────────────────────────
REVOKE ALL ON FUNCTION
  public.issue_tax_invoice(text, uuid, timestamptz, timestamptz, timestamptz),
  public.claim_account_email(uuid, text, text), public.due_account_emails(integer), public.invoke_email_jobs()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.issue_tax_invoice(text, uuid, timestamptz, timestamptz, timestamptz),
  public.claim_account_email(uuid, text, text), public.due_account_emails(integer), public.invoke_email_jobs()
  TO service_role;
