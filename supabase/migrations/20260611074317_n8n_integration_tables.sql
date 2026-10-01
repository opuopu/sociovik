
-- Email logs table
CREATE TABLE IF NOT EXISTS email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  to_email text NOT NULL,
  email_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  metadata jsonb DEFAULT '{}',
  n8n_response jsonb DEFAULT '{}',
  error_message text,
  created_at timestamptz DEFAULT now(),
  sent_at timestamptz
);
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_all_email_logs" ON email_logs FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));
CREATE INDEX IF NOT EXISTS email_logs_user_id_idx ON email_logs(user_id);
CREATE INDEX IF NOT EXISTS email_logs_created_at_idx ON email_logs(created_at DESC);

-- Approval logs table
CREATE TABLE IF NOT EXISTS approval_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('submit','approve','reject')),
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  n8n_response jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE approval_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "select_own_approval_logs" ON approval_logs FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR auth.uid() = reviewer_id OR
         EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));
CREATE POLICY "insert_own_approval_logs" ON approval_logs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_approval_logs" ON approval_logs FOR UPDATE TO authenticated
  USING (auth.uid() = reviewer_id OR EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));
CREATE POLICY "delete_own_approval_logs" ON approval_logs FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS approval_logs_post_id_idx ON approval_logs(post_id);
CREATE INDEX IF NOT EXISTS approval_logs_user_id_idx ON approval_logs(user_id);

-- n8n webhook execution logs table
CREATE TABLE IF NOT EXISTS n8n_webhook_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  webhook_endpoint text NOT NULL,
  payload jsonb DEFAULT '{}',
  response jsonb DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','timeout')),
  latency_ms integer,
  error_message text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE n8n_webhook_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_all_n8n_logs" ON n8n_webhook_logs FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));
CREATE POLICY "select_own_n8n_logs" ON n8n_webhook_logs FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS n8n_webhook_logs_endpoint_idx ON n8n_webhook_logs(webhook_endpoint);
CREATE INDEX IF NOT EXISTS n8n_webhook_logs_created_at_idx ON n8n_webhook_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS n8n_webhook_logs_status_idx ON n8n_webhook_logs(status);
