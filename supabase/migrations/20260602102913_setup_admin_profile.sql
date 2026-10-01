/*
  # Set up admin profile for edworldadvertising@gmail.com

  - Inserts users_profile row with is_admin=true, n8n_api_key, and ultimate plan
  - Uses upsert to avoid duplicates
*/

INSERT INTO users_profile (
  id,
  email,
  full_name,
  avatar_url,
  plan,
  token_bank,
  tokens_used_today,
  tokens_used_this_month,
  last_daily_reset,
  last_monthly_reset,
  is_admin,
  n8n_webhook_url,
  n8n_api_key,
  simultaneous_generations,
  created_at,
  updated_at
)
VALUES (
  '17e4a715-0f3f-4303-aa0c-bf9e7670cb13',
  'edworldadvertising@gmail.com',
  'Admin',
  '',
  'ultimate',
  180000,
  0,
  0,
  now(),
  now(),
  true,
  '',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmODU3NGUyYi1jMmQ4LTQyZjctOGJkNi1iNTlkMGFhZTA1ZGIiLCJpc3MiOiJuOG4iLCJhdWQiOiJwdWJsaWMtYXBpIiwianRpIjoiZWU4MDU3OTUtNjIxMS00NTM0LTgzN2ItZGVhOGIyN2Y4MDdhIiwiaWF0IjoxNzgwMzkzODY3fQ.2ISrbMDZwnAfepmDXWP0GddtU2g9hxdE_RTJ8PM2FDU',
  6,
  now(),
  now()
)
ON CONFLICT (id) DO UPDATE SET
  is_admin = true,
  n8n_api_key = EXCLUDED.n8n_api_key,
  plan = 'ultimate',
  token_bank = 180000,
  simultaneous_generations = 6,
  updated_at = now();
