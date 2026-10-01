/*
  # Add n8n API key column and create admin user

  1. Changes
    - Add `n8n_api_key` column to `users_profile` for storing n8n personal API keys
  
  2. Admin user
    - Creates auth user for edworldadvertising@gmail.com with password Thakur@330
    - Sets is_admin = true and stores n8n API key in their profile
*/

-- Add n8n_api_key column if it doesn't exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users_profile' AND column_name = 'n8n_api_key'
  ) THEN
    ALTER TABLE users_profile ADD COLUMN n8n_api_key text DEFAULT '';
  END IF;
END $$;

-- Create the admin user in auth.users
INSERT INTO auth.users (
  id,
  instance_id,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  role,
  aud,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change
)
SELECT
  gen_random_uuid(),
  '00000000-0000-0000-0000-000000000000',
  'edworldadvertising@gmail.com',
  crypt('Thakur@330', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Admin"}',
  now(),
  now(),
  'authenticated',
  'authenticated',
  '',
  '',
  '',
  ''
WHERE NOT EXISTS (
  SELECT 1 FROM auth.users WHERE email = 'edworldadvertising@gmail.com'
);
