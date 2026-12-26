/*
  # Buyer state and GSTIN on tax invoices

  - users_profile.billing_state: the buyer's state or union territory, exact names from
    lib/gst-states.ts. Decides CGST+SGST (same state as the seller) or IGST.
  - users_profile.billing_gstin: optional; must be a valid GSTIN whose first two digits
    are the GST code of billing_state (25 is also accepted for Dadra and Nagar Haveli and Daman and Diu).
  - A user may change these two columns on their own row only (policy up_update_own).
  - issue_tax_invoice copies them into tax_invoices.buyer_state / buyer_gstin when the
    invoice is issued, so a later change does not alter an old invoice.

  Safe to run more than once.
*/

-- GST state code of a state/UT name, or NULL. Keep in step with lib/gst-states.ts.
CREATE OR REPLACE FUNCTION public.gst_state_code(p_state text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'public' AS $$
  SELECT CASE p_state
    WHEN 'Jammu and Kashmir' THEN '01' WHEN 'Himachal Pradesh' THEN '02' WHEN 'Punjab' THEN '03'
    WHEN 'Chandigarh' THEN '04' WHEN 'Uttarakhand' THEN '05' WHEN 'Haryana' THEN '06'
    WHEN 'Delhi' THEN '07' WHEN 'Rajasthan' THEN '08' WHEN 'Uttar Pradesh' THEN '09'
    WHEN 'Bihar' THEN '10' WHEN 'Sikkim' THEN '11' WHEN 'Arunachal Pradesh' THEN '12'
    WHEN 'Nagaland' THEN '13' WHEN 'Manipur' THEN '14' WHEN 'Mizoram' THEN '15'
    WHEN 'Tripura' THEN '16' WHEN 'Meghalaya' THEN '17' WHEN 'Assam' THEN '18'
    WHEN 'West Bengal' THEN '19' WHEN 'Jharkhand' THEN '20' WHEN 'Odisha' THEN '21'
    WHEN 'Chhattisgarh' THEN '22' WHEN 'Madhya Pradesh' THEN '23' WHEN 'Gujarat' THEN '24'
    WHEN 'Dadra and Nagar Haveli and Daman and Diu' THEN '26' WHEN 'Maharashtra' THEN '27'
    WHEN 'Karnataka' THEN '29' WHEN 'Goa' THEN '30' WHEN 'Lakshadweep' THEN '31'
    WHEN 'Kerala' THEN '32' WHEN 'Tamil Nadu' THEN '33' WHEN 'Puducherry' THEN '34'
    WHEN 'Andaman and Nicobar Islands' THEN '35' WHEN 'Telangana' THEN '36'
    WHEN 'Andhra Pradesh' THEN '37' WHEN 'Ladakh' THEN '38'
  END;
$$;

-- True when a GSTIN's first two digits belong to the state. Dadra and Nagar Haveli and
-- Daman and Diu also accepts 25, the old Daman and Diu code still on GSTINs issued before 2020.
CREATE OR REPLACE FUNCTION public.gstin_matches_state(p_gstin text, p_state text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'public' AS $$
  SELECT p_gstin IS NOT NULL AND public.gst_state_code(p_state) IS NOT NULL AND (
    left(p_gstin, 2) = public.gst_state_code(p_state)
    OR (p_state = 'Dadra and Nagar Haveli and Daman and Diu' AND left(p_gstin, 2) = '25'));
$$;

ALTER TABLE public.users_profile ADD COLUMN IF NOT EXISTS billing_state text;
ALTER TABLE public.users_profile ADD COLUMN IF NOT EXISTS billing_gstin text;

ALTER TABLE public.users_profile DROP CONSTRAINT IF EXISTS users_profile_billing_state_check;
ALTER TABLE public.users_profile ADD CONSTRAINT users_profile_billing_state_check
  CHECK (billing_state IS NULL OR public.gst_state_code(billing_state) IS NOT NULL);

ALTER TABLE public.users_profile DROP CONSTRAINT IF EXISTS users_profile_billing_gstin_check;
ALTER TABLE public.users_profile ADD CONSTRAINT users_profile_billing_gstin_check
  CHECK (billing_gstin IS NULL OR (
    billing_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
    AND billing_state IS NOT NULL
    AND public.gstin_matches_state(billing_gstin, billing_state)));

-- Column grant only; the row is limited to the user's own by the existing up_update_own policy.
GRANT UPDATE (billing_state, billing_gstin) ON public.users_profile TO authenticated;

-- Same as 20261224140000, plus the buyer's state and GSTIN as known at issue time.
CREATE OR REPLACE FUNCTION public.issue_tax_invoice(
  p_payment_id text, p_subscription_id uuid, p_paid_at timestamptz,
  p_period_start timestamptz DEFAULT NULL, p_period_end timestamptz DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_id uuid; v_sub subscriptions%ROWTYPE; v_email text; v_name text; v_state text; v_gstin text;
  v_cycle text; v_fy text; v_seq integer; v_start timestamptz; v_end timestamptz;
BEGIN
  IF COALESCE(p_payment_id, '') = '' OR p_subscription_id IS NULL OR p_paid_at IS NULL THEN RETURN NULL; END IF;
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
  SELECT NULLIF(btrim(full_name), ''), billing_state, billing_gstin
    INTO v_name, v_state, v_gstin
    FROM users_profile WHERE id = v_sub.user_id;
  -- The table CHECKs already hold these; checked again so a bad value never reaches an invoice.
  IF public.gst_state_code(v_state) IS NULL THEN v_state := NULL; v_gstin := NULL; END IF;
  IF v_gstin IS NOT NULL AND (v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
      OR NOT public.gstin_matches_state(v_gstin, v_state)) THEN
    v_gstin := NULL;
  END IF;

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
    amount, currency, paid_at, period_start, period_end, buyer_name, buyer_email, buyer_state, buyer_gstin)
  VALUES (v_sub.user_id, v_sub.id, p_payment_id, v_fy, v_seq,
    'SV/' || v_fy || '/' || CASE WHEN v_seq < 10000 THEN lpad(v_seq::text, 4, '0') ELSE v_seq::text END,
    v_sub.plan, v_cycle, v_sub.amount, 'INR', p_paid_at, v_start, v_end, left(v_name, 120), v_email,
    v_state, v_gstin)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.issue_tax_invoice(text, uuid, timestamptz, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_tax_invoice(text, uuid, timestamptz, timestamptz, timestamptz) TO service_role;
