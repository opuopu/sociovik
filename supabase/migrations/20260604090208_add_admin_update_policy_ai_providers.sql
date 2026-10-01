/*
  # Add admin UPDATE policy on ai_providers

  Authenticated admin users need to update ai_providers (enable/disable, set default,
  save API keys) from the admin UI. The existing policy only allows SELECT for
  authenticated users. Adding UPDATE for admins via the is_admin() helper.
*/

CREATE POLICY "Admins can update providers"
  ON ai_providers
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
