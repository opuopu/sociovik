/*
# Payment System Infrastructure: Razorpay Integration

## Purpose
Creates all backend tables and functions needed for production Razorpay integration:
- Invoices table for invoice generation and tracking
- Token ledger for audit trail of all token changes
- Rate limit table for edge function rate limiting
- Payment events table for webhook event deduplication
- Razorpay plan registry for subscription plan mapping
- Token allocation, monthly reset, and rollover RPC functions
*/

-- ==================== INVOICES TABLE ====================

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  razorpay_invoice_id text UNIQUE,
  razorpay_invoice_number text,
  invoice_number text,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'essential', 'premium', 'ultimate')),
  amount integer NOT NULL DEFAULT 0,
  currency text DEFAULT 'INR',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'overdue', 'cancelled', 'failed')),
  issued_at timestamptz DEFAULT now(),
  paid_at timestamptz,
  due_date date,
  download_url text,
  line_items jsonb DEFAULT '[]'::jsonb,
  customer_details jsonb DEFAULT '{}'::jsonb,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inv_select" ON invoices;
CREATE POLICY "inv_select" ON invoices FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "inv_insert" ON invoices;
CREATE POLICY "inv_insert" ON invoices FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "inv_update" ON invoices;
CREATE POLICY "inv_update" ON invoices FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "inv_service" ON invoices;
CREATE POLICY "inv_service" ON invoices FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_razorpay ON invoices(razorpay_invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

-- ==================== TOKEN LEDGER TABLE ====================

CREATE TABLE IF NOT EXISTS token_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tokens_delta integer NOT NULL,
  balance_after integer,
  source text NOT NULL CHECK (source IN ('payment', 'generation', 'daily_reset', 'monthly_reset', 'rollover', 'admin_adjustment', 'refund', 'topup')),
  plan text,
  subscription_id uuid,
  invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  description text DEFAULT '',
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE token_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tl_select" ON token_ledger;
CREATE POLICY "tl_select" ON token_ledger FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "tl_service" ON token_ledger;
CREATE POLICY "tl_service" ON token_ledger FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_token_ledger_user ON token_ledger(user_id);
CREATE INDEX IF NOT EXISTS idx_token_ledger_created ON token_ledger(created_at);
CREATE INDEX IF NOT EXISTS idx_token_ledger_source ON token_ledger(source);

-- ==================== RATE LIMITS TABLE ====================

CREATE TABLE IF NOT EXISTS rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier text NOT NULL,
  function_name text NOT NULL,
  request_count integer NOT NULL DEFAULT 1,
  window_start timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rl_service" ON rate_limits;
CREATE POLICY "rl_service" ON rate_limits FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON rate_limits(identifier, function_name, window_start);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits(expires_at);

-- ==================== PAYMENT EVENTS TABLE (Webhook Dedup) ====================

CREATE TABLE IF NOT EXISTS payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text UNIQUE NOT NULL,
  event_type text NOT NULL,
  entity_id text,
  entity_type text,
  payload jsonb DEFAULT '{}'::jsonb,
  processed_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pe_service" ON payment_events;
CREATE POLICY "pe_service" ON payment_events FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_payment_events_event_id ON payment_events(event_id);

-- ==================== RAZORPAY PLANS REGISTRY ====================

CREATE TABLE IF NOT EXISTS razorpay_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key text NOT NULL CHECK (plan_key IN ('free', 'essential', 'premium', 'ultimate')),
  razorpay_plan_id text,
  razorpay_item_id text,
  amount integer NOT NULL DEFAULT 0,
  currency text DEFAULT 'INR',
  interval text DEFAULT 'monthly',
  period integer DEFAULT 1,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE razorpay_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rp_select" ON razorpay_plans;
CREATE POLICY "rp_select" ON razorpay_plans FOR SELECT TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "rp_service" ON razorpay_plans;
CREATE POLICY "rp_service" ON razorpay_plans FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE UNIQUE INDEX IF NOT EXISTS idx_razorpay_plans_key ON razorpay_plans(plan_key);

-- ==================== ADD COLUMNS TO subscriptions ====================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'subscriptions' AND column_name = 'razorpay_payment_id') THEN
    ALTER TABLE subscriptions ADD COLUMN razorpay_payment_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'subscriptions' AND column_name = 'razorpay_order_id') THEN
    ALTER TABLE subscriptions ADD COLUMN razorpay_order_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'subscriptions' AND column_name = 'razorpay_signature') THEN
    ALTER TABLE subscriptions ADD COLUMN razorpay_signature text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'subscriptions' AND column_name = 'previous_plan') THEN
    ALTER TABLE subscriptions ADD COLUMN previous_plan text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'subscriptions' AND column_name = 'retry_count') THEN
    ALTER TABLE subscriptions ADD COLUMN retry_count integer DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'subscriptions' AND column_name = 'last_retry_at') THEN
    ALTER TABLE subscriptions ADD COLUMN last_retry_at timestamptz;
  END IF;
END $$;

-- ==================== RPC: ALLOCATE TOKENS ON PAYMENT ====================

CREATE OR REPLACE FUNCTION allocate_tokens_on_payment(
  p_user_id uuid,
  p_plan text,
  p_subscription_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_bank integer;
  v_current_plan text;
  v_new_bank integer;
  v_tokens_to_add integer;
  v_plan_token_bank integer;
BEGIN
  SELECT token_bank, plan INTO v_current_bank, v_current_plan
  FROM users_profile WHERE id = p_user_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'User profile not found');
  END IF;

  v_plan_token_bank := CASE p_plan
    WHEN 'free' THEN 150
    WHEN 'essential' THEN 25500
    WHEN 'premium' THEN 75000
    WHEN 'ultimate' THEN 180000
    ELSE 150
  END;

  IF v_current_plan = p_plan THEN
    v_tokens_to_add := CASE p_plan
      WHEN 'essential' THEN 8500
      WHEN 'premium' THEN 25000
      WHEN 'ultimate' THEN 60000
      ELSE 150
    END;
    v_new_bank := v_current_bank + v_tokens_to_add;
  ELSIF v_current_plan = 'free' OR (
    (v_current_plan = 'essential' AND p_plan IN ('premium', 'ultimate')) OR
    (v_current_plan = 'premium' AND p_plan = 'ultimate')
  ) THEN
    v_tokens_to_add := v_plan_token_bank - v_current_bank;
    IF v_tokens_to_add < 0 THEN v_tokens_to_add := 0; END IF;
    v_new_bank := v_current_bank + v_tokens_to_add;
  ELSE
    v_new_bank := v_plan_token_bank;
    v_tokens_to_add := v_plan_token_bank - v_current_bank;
  END IF;

  UPDATE users_profile
  SET token_bank = v_new_bank,
      plan = p_plan,
      tokens_used_this_month = 0,
      last_monthly_reset = now(),
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, subscription_id, description)
  VALUES (p_user_id, v_tokens_to_add, v_new_bank, 'payment', p_plan, p_subscription_id, 'Token allocation on payment');

  RETURN jsonb_build_object(
    'success', true,
    'token_bank', v_new_bank,
    'tokens_added', v_tokens_to_add,
    'plan', p_plan
  );
END;
$$;

GRANT EXECUTE ON FUNCTION allocate_tokens_on_payment TO authenticated;

-- ==================== RPC: MONTHLY TOKEN RESET ====================

CREATE OR REPLACE FUNCTION monthly_token_reset(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile record;
  v_tokens_to_add integer;
  v_new_bank integer;
  v_should_reset boolean := false;
BEGIN
  SELECT token_bank, tokens_used_this_month, last_monthly_reset, plan
    INTO v_profile
  FROM users_profile WHERE id = p_user_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'User profile not found');
  END IF;

  IF v_profile.last_monthly_reset IS NULL OR
     v_profile.last_monthly_reset < (now() - interval '30 days') THEN
    v_should_reset := true;
  END IF;

  IF NOT v_should_reset THEN
    RETURN jsonb_build_object('success', true, 'reset', false, 'message', 'Not due for reset');
  END IF;

  v_tokens_to_add := CASE v_profile.plan
    WHEN 'essential' THEN 8500
    WHEN 'premium' THEN 25000
    WHEN 'ultimate' THEN 60000
    WHEN 'free' THEN 150
    ELSE 0
  END;

  v_new_bank := v_profile.token_bank + v_tokens_to_add;

  UPDATE users_profile
  SET token_bank = v_new_bank,
      tokens_used_this_month = 0,
      last_monthly_reset = now(),
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, description)
  VALUES (p_user_id, v_tokens_to_add, v_new_bank, 'monthly_reset', v_profile.plan, 'Monthly token reset');

  RETURN jsonb_build_object(
    'success', true,
    'reset', true,
    'token_bank', v_new_bank,
    'tokens_added', v_tokens_to_add
  );
END;
$$;

GRANT EXECUTE ON FUNCTION monthly_token_reset TO authenticated;

-- ==================== RPC: TOKEN ROLLOVER ====================

CREATE OR REPLACE FUNCTION token_rollover(p_user_id uuid, p_new_plan text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_bank integer;
  v_current_plan text;
  v_rollover_cap integer;
  v_rolled_over integer;
  v_new_bank integer;
BEGIN
  SELECT token_bank, plan INTO v_current_bank, v_current_plan
  FROM users_profile WHERE id = p_user_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'User profile not found');
  END IF;

  v_rollover_cap := CASE p_new_plan
    WHEN 'free' THEN 0
    WHEN 'essential' THEN 10000
    WHEN 'premium' THEN 25000
    WHEN 'ultimate' THEN 50000
    ELSE 0
  END;

  IF v_current_bank <= 0 THEN
    v_rolled_over := 0;
  ELSIF v_current_bank <= v_rollover_cap THEN
    v_rolled_over := v_current_bank;
  ELSE
    v_rolled_over := v_rollover_cap;
  END IF;

  INSERT INTO token_ledger (user_id, tokens_delta, balance_after, source, plan, description)
  VALUES (p_user_id, v_rolled_over, v_current_bank, 'rollover', p_new_plan,
          'Token rollover: ' || v_rolled_over || ' tokens carried over to ' || p_new_plan);

  RETURN jsonb_build_object(
    'success', true,
    'rolled_over_tokens', v_rolled_over,
    'rollover_cap', v_rollover_cap,
    'previous_bank', v_current_bank
  );
END;
$$;

GRANT EXECUTE ON FUNCTION token_rollover TO authenticated;

-- ==================== RPC: CHECK RATE LIMIT ====================

CREATE OR REPLACE FUNCTION check_rate_limit(
  p_identifier text,
  p_function_name text,
  p_max_requests integer DEFAULT 60,
  p_window_seconds integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing record;
  v_window_start timestamptz;
  v_window_end timestamptz;
  v_now timestamptz := now();
BEGIN
  v_window_start := v_now - (p_window_seconds || ' seconds')::interval;
  v_window_end := v_now;

  DELETE FROM rate_limits WHERE expires_at < v_now;

  SELECT * INTO v_existing
  FROM rate_limits
  WHERE identifier = p_identifier
    AND function_name = p_function_name
    AND window_start > v_window_start
  ORDER BY window_start DESC
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.request_count >= p_max_requests THEN
      RETURN jsonb_build_object('allowed', false, 'remaining', 0, 'reset_at', v_existing.expires_at);
    END IF;

    UPDATE rate_limits
    SET request_count = request_count + 1
    WHERE id = v_existing.id;

    RETURN jsonb_build_object(
      'allowed', true,
      'remaining', p_max_requests - (v_existing.request_count + 1),
      'reset_at', v_existing.expires_at
    );
  ELSE
    INSERT INTO rate_limits (identifier, function_name, request_count, window_start, expires_at)
    VALUES (p_identifier, p_function_name, 1, v_now, v_window_end + (p_window_seconds || ' seconds')::interval);

    RETURN jsonb_build_object('allowed', true, 'remaining', p_max_requests - 1, 'reset_at', v_window_end + (p_window_seconds || ' seconds')::interval);
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION check_rate_limit TO authenticated;
