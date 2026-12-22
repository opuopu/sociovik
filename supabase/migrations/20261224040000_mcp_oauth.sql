SET LOCAL lock_timeout = '5s';
/*
  Sign-in for apps that use the SocioVik MCP server (ADR-035). Additive.
  - An app registers itself (mcp_oauth_clients), sends the person to /oauth/authorize, and gets a code
    that works once, for 5 minutes, only with the app's own proof (PKCE, S256).
  - The code is swapped for an access token (1 hour) and a refresh token (30 days). Each refresh gives a
    new pair. A refresh token used twice ends the whole connection.
  - Only SHA-256 hashes are stored. Tokens are made by the edge function; the database never sees them.
  - A connection (mcp_oauth_grants) belongs to one person, one workspace and one app, and never gives
    more than the person has: mcp_call runs every tool as that person (ADR-007, ADR-032).
  - No direct table rights. The app uses consent/approve/list/revoke; the edge function uses the rest.
*/
CREATE TABLE IF NOT EXISTS public.mcp_oauth_clients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  redirect_uris text[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10),
  client_uri    text CHECK (client_uri IS NULL OR char_length(client_uri) <= 300),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mcp_oauth_clients_created_idx ON public.mcp_oauth_clients (created_at);

CREATE TABLE IF NOT EXISTS public.mcp_oauth_grants (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL REFERENCES public.mcp_oauth_clients(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  scopes       text[] NOT NULL CHECK (scopes <@ ARRAY['read', 'write_drafts', 'schedule'] AND 'read' = ANY (scopes)),
  expires_at   timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mcp_oauth_grants_owner_idx ON public.mcp_oauth_grants (user_id, workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mcp_oauth_grants_client_idx ON public.mcp_oauth_grants (client_id);
CREATE INDEX IF NOT EXISTS mcp_oauth_grants_workspace_idx ON public.mcp_oauth_grants (workspace_id);

CREATE TABLE IF NOT EXISTS public.mcp_oauth_codes (
  code_hash      text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  client_id      uuid NOT NULL REFERENCES public.mcp_oauth_clients(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id   uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  scopes         text[] NOT NULL CHECK (scopes <@ ARRAY['read', 'write_drafts', 'schedule'] AND 'read' = ANY (scopes)),
  redirect_uri   text NOT NULL,
  code_challenge text NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  resource       text CHECK (resource IS NULL OR char_length(resource) <= 300),
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz,
  grant_id       uuid REFERENCES public.mcp_oauth_grants(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_expires_idx ON public.mcp_oauth_codes (expires_at);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_client_idx ON public.mcp_oauth_codes (client_id);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_user_idx ON public.mcp_oauth_codes (user_id);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_workspace_idx ON public.mcp_oauth_codes (workspace_id);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_grant_idx ON public.mcp_oauth_codes (grant_id);

CREATE TABLE IF NOT EXISTS public.mcp_oauth_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id   uuid NOT NULL REFERENCES public.mcp_oauth_grants(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('access', 'refresh')),
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  scopes     text[] NOT NULL CHECK (scopes <@ ARRAY['read', 'write_drafts', 'schedule'] AND 'read' = ANY (scopes)),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mcp_oauth_tokens_hash_key ON public.mcp_oauth_tokens (token_hash);
CREATE INDEX IF NOT EXISTS mcp_oauth_tokens_grant_idx ON public.mcp_oauth_tokens (grant_id, expires_at);

ALTER TABLE public.mcp_oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_oauth_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_oauth_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_oauth_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_clients, public.mcp_oauth_grants, public.mcp_oauth_codes, public.mcp_oauth_tokens FROM PUBLIC, anon, authenticated;

-- ── Rules shared by the functions below ──────────────────────

-- A return address an app may register: https, http on this computer only, or the link of a known desktop app.
-- No spaces, no backslash, no fragment, no name and password part.
CREATE OR REPLACE FUNCTION public.mcp_oauth_redirect_ok(p_uri text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT p_uri IS NOT NULL AND char_length(p_uri) <= 500 AND (
       p_uri ~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?][^[:space:]#\\]*)?$'
    OR p_uri ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?([/?][^[:space:]#\\]*)?$'
    OR p_uri ~ '^(cursor|vscode|vscode-insiders)://[A-Za-z0-9._-]+([/?][^[:space:]#\\]*)?$')
$$;

-- The same address as one the app registered. Letter for letter; only the port of an address on the
-- person's own computer may differ (OAuth 2.1, section 2.3.1: desktop apps pick a free port each time).
CREATE OR REPLACE FUNCTION public.mcp_oauth_redirect_matches(p_registered text[], p_uri text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT p_uri IS NOT NULL AND public.mcp_oauth_redirect_ok(p_uri) AND EXISTS (
    SELECT 1 FROM unnest(coalesce(p_registered, '{}')) r
    WHERE r = p_uri
       OR (r ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?([/?]|$)'
           AND regexp_replace(r, '^(http://(localhost|127\.0\.0\.1|\[::1\]))(:[0-9]{1,5})?', '\1')
             = regexp_replace(p_uri, '^(http://(localhost|127\.0\.0\.1|\[::1\]))(:[0-9]{1,5})?', '\1')))
$$;

-- Access levels as asked, with read always added. NULL when one is unknown.
CREATE OR REPLACE FUNCTION public.mcp_oauth_scopes(p_scopes text[])
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN coalesce(p_scopes, '{}') <@ ARRAY['read', 'write_drafts', 'schedule']
    THEN ARRAY(SELECT DISTINCT s FROM unnest(array_append(coalesce(p_scopes, '{}'), 'read')) s ORDER BY s) END
$$;

-- ── For the app: the consent page and Settings > AI Tools ────

-- What the consent page shows: the app that asks, and the workspaces of the signed-in person.
CREATE OR REPLACE FUNCTION public.mcp_oauth_consent_info(p_client_id uuid, p_redirect_uri text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  c mcp_oauth_clients;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT * INTO c FROM mcp_oauth_clients k WHERE k.id = p_client_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SocioVik does not know this app';
  END IF;
  IF NOT public.mcp_oauth_redirect_matches(c.redirect_uris, p_redirect_uri) THEN
    RAISE EXCEPTION 'The app gave a return address it did not register';
  END IF;
  RETURN jsonb_build_object('name', c.name, 'site', c.client_uri,
    'workspaces', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'can_write', public.has_workspace_permission(w.id, v_uid, 'publish'))
                       ORDER BY lower(w.name), w.id)
      FROM (SELECT w.id, w.name FROM workspaces w
            WHERE (w.owner_id = v_uid OR EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id = v_uid))
              AND public.workspace_role(w.id, v_uid) IS NOT NULL
            ORDER BY lower(w.name), w.id LIMIT 200) w), '[]'::jsonb));
END $$;

-- The person says yes. Gives a code that works once, for 5 minutes, for this app and this return address.
CREATE OR REPLACE FUNCTION public.mcp_oauth_approve(p_client_id uuid, p_redirect_uri text, p_code_challenge text,
                                                    p_workspace_id uuid, p_scopes text[], p_resource text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_scopes text[] := public.mcp_oauth_scopes(p_scopes);
  v_code text;
  v_rate jsonb;
BEGIN
  IF v_uid IS NULL OR p_workspace_id IS NULL OR public.workspace_role(p_workspace_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM mcp_oauth_clients k WHERE k.id = p_client_id) THEN
    RAISE EXCEPTION 'SocioVik does not know this app';
  END IF;
  IF NOT public.mcp_oauth_redirect_matches((SELECT k.redirect_uris FROM mcp_oauth_clients k WHERE k.id = p_client_id), p_redirect_uri) THEN
    RAISE EXCEPTION 'The app gave a return address it did not register';
  END IF;
  IF p_code_challenge IS NULL OR p_code_challenge !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'The app did not send a valid proof';
  END IF;
  IF v_scopes IS NULL THEN
    RAISE EXCEPTION 'Unknown access level';
  END IF;
  IF v_scopes && ARRAY['write_drafts', 'schedule'] AND NOT public.has_workspace_permission(p_workspace_id, v_uid, 'publish') THEN
    RAISE EXCEPTION 'You cannot write posts in this workspace';
  END IF;
  IF char_length(coalesce(p_resource, '')) > 300 THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  v_rate := public.check_rate_limit('mcp_oauth_code:' || v_uid::text, 'mcp_oauth', 30, 3600);
  IF coalesce((v_rate->>'allowed')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Too many tries. Wait an hour.';
  END IF;

  DELETE FROM mcp_oauth_codes c WHERE c.expires_at < now() - interval '1 day';
  v_code := 'svc_' || encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO mcp_oauth_codes (code_hash, client_id, user_id, workspace_id, scopes, redirect_uri, code_challenge, resource, expires_at)
  VALUES (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), p_client_id, v_uid, p_workspace_id, v_scopes, p_redirect_uri,
          p_code_challenge, nullif(p_resource, ''), now() + interval '5 minutes');
  RETURN jsonb_build_object('code', v_code, 'expires_in', 300);
END $$;

CREATE OR REPLACE FUNCTION public.list_mcp_oauth_grants(p_workspace_id uuid)
RETURNS TABLE (id uuid, app_name text, app_site text, scopes text[], created_at timestamptz, last_used_at timestamptz, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT g.id, c.name, c.client_uri, g.scopes, g.created_at, g.last_used_at, g.expires_at
  FROM mcp_oauth_grants g JOIN mcp_oauth_clients c ON c.id = g.client_id
  WHERE g.user_id = auth.uid() AND g.workspace_id = p_workspace_id AND g.revoked_at IS NULL AND g.expires_at > now()
  ORDER BY g.created_at DESC, g.id
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.revoke_mcp_oauth_grant(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE mcp_oauth_grants g SET revoked_at = now()
  WHERE g.id = p_id AND g.user_id = auth.uid() AND g.revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  DELETE FROM mcp_oauth_tokens t WHERE t.grant_id = p_id;
END $$;

-- ── For the server (edge function mcp) ───────────────────────
-- These answer {"error": code, "message": text} instead of raising, so that what they save
-- (a connection ended after a replay, a call counted) is kept.

-- An app registers itself. Anyone may, so: few per address, a daily total, and unused ones are cleared.
CREATE OR REPLACE FUNCTION public.mcp_oauth_register(p_name text, p_redirect_uris text[], p_client_uri text, p_caller text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g')), 80);
  v_uris text[] := ARRAY(SELECT DISTINCT u FROM unnest(coalesce(p_redirect_uris, '{}')) u ORDER BY u);
  v_site text := nullif(btrim(coalesce(p_client_uri, '')), '');
  v_id uuid;
  v_at timestamptz;
BEGIN
  IF coalesce((public.check_rate_limit('mcp_oauth_reg:' || left(coalesce(p_caller, '-'), 64), 'mcp_oauth', 20, 3600)->>'allowed')::boolean, false) IS NOT TRUE
     OR coalesce((public.check_rate_limit('mcp_oauth_reg:all', 'mcp_oauth', 2000, 86400)->>'allowed')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('error', 'rate', 'message', 'Too many apps registered. Try again later.');
  END IF;
  IF cardinality(v_uris) NOT BETWEEN 1 AND 10 OR EXISTS (SELECT 1 FROM unnest(v_uris) u WHERE NOT public.mcp_oauth_redirect_ok(u)) THEN
    RETURN jsonb_build_object('error', 'invalid_redirect_uri',
      'message', 'Give 1 to 10 return addresses: https, or http on localhost.');
  END IF;
  IF v_name = '' THEN
    v_name := 'App without a name';
  END IF;
  IF v_site IS NOT NULL AND (char_length(v_site) > 300 OR v_site !~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?][^[:space:]#\\]*)?$') THEN
    v_site := NULL;
  END IF;

  -- Apps that registered long ago and that nobody connected.
  DELETE FROM mcp_oauth_clients k
  WHERE k.id IN (SELECT o.id FROM mcp_oauth_clients o
                 WHERE o.created_at < now() - interval '90 days'
                   AND NOT EXISTS (SELECT 1 FROM mcp_oauth_grants g WHERE g.client_id = o.id)
                 ORDER BY o.created_at LIMIT 200);

  INSERT INTO mcp_oauth_clients (name, redirect_uris, client_uri) VALUES (v_name, v_uris, v_site)
  RETURNING id, created_at INTO v_id, v_at;
  RETURN jsonb_build_object('client_id', v_id, 'client_name', v_name, 'redirect_uris', to_jsonb(v_uris),
    'client_uri', v_site, 'issued_at', floor(extract(epoch FROM v_at))::bigint);
END $$;

-- Swaps a code for the first pair of tokens. p_challenge is what the edge function worked out from the
-- app's proof (PKCE); p_resource is this server's own address.
CREATE OR REPLACE FUNCTION public.mcp_oauth_exchange_code(p_code_hash text, p_client_id uuid, p_redirect_uri text, p_challenge text,
                                                          p_resource text, p_access_hash text, p_refresh_hash text, p_caller text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c mcp_oauth_codes;
  v_grant uuid;
  v_bad constant jsonb := jsonb_build_object('error', 'invalid_grant', 'message', 'The code is wrong, used or too old. Connect again.');
BEGIN
  IF p_access_hash IS NULL OR p_access_hash !~ '^[0-9a-f]{64}$' OR p_refresh_hash IS NULL OR p_refresh_hash !~ '^[0-9a-f]{64}$'
     OR p_access_hash = p_refresh_hash THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF coalesce((public.check_rate_limit('mcp_oauth_tok:' || left(coalesce(p_caller, '-'), 64), 'mcp_oauth', 120, 60)->>'allowed')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('error', 'rate', 'message', 'Too many tries. Wait a minute.');
  END IF;
  IF p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}$' OR p_client_id IS NULL THEN
    RETURN v_bad;
  END IF;
  SELECT * INTO c FROM mcp_oauth_codes k WHERE k.code_hash = p_code_hash FOR UPDATE;
  IF NOT FOUND OR c.client_id <> p_client_id THEN
    RETURN v_bad;
  END IF;
  IF c.used_at IS NOT NULL THEN
    -- A code used twice: somebody else may hold it. End what the first use gave.
    UPDATE mcp_oauth_grants g SET revoked_at = now() WHERE g.id = c.grant_id AND g.revoked_at IS NULL;
    DELETE FROM mcp_oauth_tokens t WHERE t.grant_id = c.grant_id;
    RETURN v_bad;
  END IF;
  IF c.expires_at <= now()
     OR (p_redirect_uri IS NOT NULL AND p_redirect_uri <> c.redirect_uri)
     OR p_challenge IS NULL OR p_challenge <> c.code_challenge
     OR public.workspace_role(c.workspace_id, c.user_id) IS NULL THEN
    RETURN v_bad;
  END IF;
  IF c.resource IS NOT NULL AND c.resource IS DISTINCT FROM p_resource THEN
    RETURN jsonb_build_object('error', 'invalid_target', 'message', 'The code was given for another server.');
  END IF;

  -- One at a time per person, so the count below holds.
  PERFORM pg_advisory_xact_lock(hashtextextended('mcp_oauth:' || c.user_id::text, 0));
  -- Connecting the same app to the same workspace again replaces the old connection.
  DELETE FROM mcp_oauth_tokens t WHERE t.grant_id IN (
    SELECT g.id FROM mcp_oauth_grants g
    WHERE g.client_id = c.client_id AND g.user_id = c.user_id AND g.workspace_id = c.workspace_id AND g.revoked_at IS NULL);
  UPDATE mcp_oauth_grants g SET revoked_at = now()
  WHERE g.client_id = c.client_id AND g.user_id = c.user_id AND g.workspace_id = c.workspace_id AND g.revoked_at IS NULL;
  IF (SELECT count(*) FROM mcp_oauth_grants g WHERE g.user_id = c.user_id AND g.revoked_at IS NULL AND g.expires_at > now()) >= 50 THEN
    RETURN jsonb_build_object('error', 'invalid_grant', 'message', 'You have 50 connected apps. Disconnect one in SocioVik first.');
  END IF;

  INSERT INTO mcp_oauth_grants (client_id, user_id, workspace_id, scopes, expires_at)
  VALUES (c.client_id, c.user_id, c.workspace_id, c.scopes, now() + interval '30 days')
  RETURNING id INTO v_grant;
  UPDATE mcp_oauth_codes k SET used_at = now(), grant_id = v_grant WHERE k.code_hash = p_code_hash;
  INSERT INTO mcp_oauth_tokens (grant_id, kind, token_hash, scopes, expires_at) VALUES
    (v_grant, 'access', p_access_hash, c.scopes, now() + interval '1 hour'),
    (v_grant, 'refresh', p_refresh_hash, c.scopes, now() + interval '30 days');
  RETURN jsonb_build_object('scopes', to_jsonb(c.scopes), 'expires_in', 3600);
END $$;

-- Swaps a refresh token for a new pair. The old refresh token stops working; if it comes back a second
-- time, the connection ends. p_scopes may ask for less than the person allowed, never for more.
CREATE OR REPLACE FUNCTION public.mcp_oauth_refresh(p_refresh_hash text, p_client_id uuid, p_scopes text[],
                                                    p_access_hash text, p_new_refresh_hash text, p_caller text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r mcp_oauth_tokens;
  g mcp_oauth_grants;
  v_scopes text[];
  v_bad constant jsonb := jsonb_build_object('error', 'invalid_grant', 'message', 'The connection has ended. Connect again.');
BEGIN
  IF p_access_hash IS NULL OR p_access_hash !~ '^[0-9a-f]{64}$' OR p_new_refresh_hash IS NULL OR p_new_refresh_hash !~ '^[0-9a-f]{64}$'
     OR p_access_hash = p_new_refresh_hash OR p_new_refresh_hash = p_refresh_hash THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF coalesce((public.check_rate_limit('mcp_oauth_tok:' || left(coalesce(p_caller, '-'), 64), 'mcp_oauth', 120, 60)->>'allowed')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('error', 'rate', 'message', 'Too many tries. Wait a minute.');
  END IF;
  IF p_refresh_hash IS NULL OR p_refresh_hash !~ '^[0-9a-f]{64}$' OR p_client_id IS NULL THEN
    RETURN v_bad;
  END IF;
  SELECT * INTO r FROM mcp_oauth_tokens t WHERE t.token_hash = p_refresh_hash AND t.kind = 'refresh';
  IF NOT FOUND THEN
    RETURN v_bad;
  END IF;
  -- The connection row is the lock: two swaps of one token never both win.
  SELECT * INTO g FROM mcp_oauth_grants x WHERE x.id = r.grant_id FOR UPDATE;
  IF NOT FOUND OR g.client_id <> p_client_id OR g.revoked_at IS NOT NULL THEN
    RETURN v_bad;
  END IF;
  SELECT * INTO r FROM mcp_oauth_tokens t WHERE t.id = r.id;
  IF NOT FOUND THEN
    RETURN v_bad;
  END IF;
  IF r.used_at IS NOT NULL THEN
    UPDATE mcp_oauth_grants x SET revoked_at = now() WHERE x.id = g.id;
    DELETE FROM mcp_oauth_tokens t WHERE t.grant_id = g.id;
    RETURN v_bad;
  END IF;
  IF r.expires_at <= now() OR g.expires_at <= now() OR public.workspace_role(g.workspace_id, g.user_id) IS NULL THEN
    RETURN v_bad;
  END IF;
  IF p_scopes IS NULL OR cardinality(p_scopes) = 0 THEN
    v_scopes := g.scopes;
  ELSE
    v_scopes := public.mcp_oauth_scopes(p_scopes);
    IF v_scopes IS NULL OR NOT v_scopes <@ g.scopes THEN
      RETURN jsonb_build_object('error', 'invalid_scope', 'message', 'The app asked for more than you allowed. Connect again to change it.');
    END IF;
  END IF;

  UPDATE mcp_oauth_tokens t SET used_at = now() WHERE t.id = r.id;
  DELETE FROM mcp_oauth_tokens t WHERE t.grant_id = g.id AND t.expires_at < now();
  INSERT INTO mcp_oauth_tokens (grant_id, kind, token_hash, scopes, expires_at) VALUES
    (g.id, 'access', p_access_hash, v_scopes, now() + interval '1 hour'),
    (g.id, 'refresh', p_new_refresh_hash, g.scopes, now() + interval '30 days');
  UPDATE mcp_oauth_grants x SET expires_at = now() + interval '30 days', last_used_at = now() WHERE x.id = g.id;
  RETURN jsonb_build_object('scopes', to_jsonb(v_scopes), 'expires_in', 3600);
END $$;

-- The app itself ends a token (RFC 7009). A refresh token ends the connection; an access token only itself.
CREATE OR REPLACE FUNCTION public.mcp_oauth_revoke_token(p_token_hash text, p_client_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r mcp_oauth_tokens;
BEGIN
  SELECT t.* INTO r FROM mcp_oauth_tokens t JOIN mcp_oauth_grants g ON g.id = t.grant_id
  WHERE t.token_hash = p_token_hash AND g.client_id = p_client_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF r.kind = 'refresh' THEN
    UPDATE mcp_oauth_grants g SET revoked_at = now() WHERE g.id = r.grant_id AND g.revoked_at IS NULL;
    DELETE FROM mcp_oauth_tokens t WHERE t.grant_id = r.grant_id;
  ELSE
    DELETE FROM mcp_oauth_tokens t WHERE t.id = r.id;
  END IF;
END $$;

-- ── mcp_call, now also for connected apps ────────────────────
-- The same as in 20261223260000_mcp_tokens.sql, except: a hash that is no access key is looked up as the
-- access token of a connected app; last use is saved on the connection; calls are counted per connection.
CREATE OR REPLACE FUNCTION public.mcp_call(p_token_hash text, p_tool text, p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  t mcp_tokens;
  v_oauth boolean := false;
  v_uid uuid;
  v_ws uuid;
  v_args jsonb := CASE WHEN jsonb_typeof(p_args) = 'object' THEN p_args ELSE '{}'::jsonb END;
  v_need text;
  v_result jsonb;
  v_limit int;
  v_offset int;
  v_account uuid;
  v_platform text;
  v_content text;
  v_at timestamptz;
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
  v_max int;
  v_rate jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('error', 'No working key', 'code', 'auth');
  END IF;
  SELECT * INTO t FROM mcp_tokens k WHERE k.token_hash = p_token_hash AND k.revoked_at IS NULL AND k.expires_at > now();
  IF NOT FOUND THEN
    -- An access token of a connected app (ADR-035). From here on t.id is the connection.
    SELECT g.id, g.user_id, g.workspace_id, a.scopes INTO t.id, t.user_id, t.workspace_id, t.scopes
    FROM mcp_oauth_tokens a JOIN mcp_oauth_grants g ON g.id = a.grant_id
    WHERE a.token_hash = p_token_hash AND a.kind = 'access' AND a.expires_at > now()
      AND g.revoked_at IS NULL AND g.expires_at > now();
    v_oauth := FOUND;
  END IF;
  IF t.id IS NULL OR public.workspace_role(t.workspace_id, t.user_id) IS NULL THEN
    RETURN jsonb_build_object('error', 'No working key', 'code', 'auth');
  END IF;
  v_uid := t.user_id;
  v_ws := t.workspace_id;

  v_rate := public.check_rate_limit('mcp:' || t.id::text, 'mcp', 120, 60);
  IF coalesce((v_rate->>'allowed')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('error', 'Too many calls. Wait a minute.', 'code', 'rate');
  END IF;
  IF v_oauth THEN
    UPDATE mcp_oauth_grants g SET last_used_at = now()
    WHERE g.id = t.id AND (g.last_used_at IS NULL OR g.last_used_at < now() - interval '1 minute');
  ELSE
    UPDATE mcp_tokens k SET last_used_at = now()
    WHERE k.id = t.id AND (k.last_used_at IS NULL OR k.last_used_at < now() - interval '1 minute');
  END IF;

  v_need := CASE p_tool
    WHEN 'session' THEN 'read' WHEN 'list_workspaces' THEN 'read' WHEN 'list_accounts' THEN 'read'
    WHEN 'list_posts' THEN 'read' WHEN 'get_analytics_summary' THEN 'read' WHEN 'list_queue_slots' THEN 'read'
    WHEN 'create_draft' THEN 'write_drafts' WHEN 'schedule_post' THEN 'schedule' END;
  IF v_need IS NULL THEN
    RETURN jsonb_build_object('error', 'Unknown tool', 'code', 'input');
  END IF;
  IF NOT v_need = ANY (t.scopes) THEN
    RETURN jsonb_build_object('error', CASE WHEN v_oauth THEN 'This app may not do this. Connect it again and allow more.'
      ELSE 'This key may not do this. Create a key with more access in SocioVik.' END, 'code', 'scope');
  END IF;

  -- From here on the database sees the key's owner as the signed-in person.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  BEGIN
    v_limit := least(greatest(coalesce((v_args->>'limit')::int, 20), 1), 50);
    v_offset := least(greatest(coalesce((v_args->>'offset')::int, 0), 0), 100000);

    IF p_tool IN ('session', 'list_workspaces') THEN
      SELECT jsonb_build_object('workspaces', jsonb_build_array(jsonb_build_object(
          'id', w.id, 'name', w.name, 'role', public.workspace_role(w.id, v_uid), 'timezone', w.timezone, 'key_access', to_jsonb(t.scopes))))
      INTO v_result FROM workspaces w WHERE w.id = v_ws;

    ELSIF p_tool = 'list_accounts' THEN
      SELECT jsonb_build_object('total', coalesce(max(a.total_count), 0),
          'accounts', coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'platform', a.platform, 'name', a.name, 'username', a.username,
            'status', a.connection_status, 'shared', a.is_shared, 'can_post', a.can_post) ORDER BY lower(a.name), a.id), '[]'::jsonb))
      INTO v_result
      FROM public.list_workspace_accounts(v_ws, nullif(btrim(coalesce(v_args->>'search', '')), ''),
        CASE WHEN nullif(v_args->>'platform', '') IS NULL THEN NULL ELSE ARRAY[v_args->>'platform'] END,
        NULL, NULL, NULL, v_limit, v_offset) a;

    ELSIF p_tool = 'list_posts' THEN
      v_result := public.list_workspace_posts(v_ws, coalesce(nullif(v_args->>'state', ''), 'all'),
        CASE WHEN nullif(v_args->>'account_id', '') IS NULL THEN NULL ELSE ARRAY[(v_args->>'account_id')::uuid] END,
        NULL, CASE WHEN nullif(v_args->>'platform', '') IS NULL THEN NULL ELSE ARRAY[v_args->>'platform'] END,
        NULL, public.mcp_arg_time(v_args, 'from'), public.mcp_arg_time(v_args, 'to'),
        nullif(btrim(coalesce(v_args->>'search', '')), ''), v_limit, v_offset, NULL::uuid[]);
      SELECT jsonb_build_object('counts', v_result->'counts',
          'posts', coalesce(jsonb_agg(jsonb_build_object('id', p->'id', 'state', p->'state', 'platform', p->'platform',
            'account_id', p->'account_id', 'account_name', p->'account_name', 'author_name', p->'author_name',
            'content', p->'content', 'scheduled_at', p->'scheduled_at', 'published_at', p->'published_at',
            'permalink', p->'permalink', 'error_message', p->'error_message') ORDER BY n), '[]'::jsonb))
      INTO v_result FROM jsonb_array_elements(v_result->'posts') WITH ORDINALITY AS x(p, n);

    ELSIF p_tool = 'get_analytics_summary' THEN
      IF NOT public.has_workspace_permission(v_ws, v_uid, 'analytics') THEN
        RAISE EXCEPTION 'Not allowed';
      END IF;
      v_to := coalesce(public.mcp_arg_time(v_args, 'to'), now());
      v_from := coalesce(public.mcp_arg_time(v_args, 'from'), v_to - interval '30 days');
      IF v_from >= v_to OR v_to - v_from > interval '366 days' THEN
        RAISE EXCEPTION 'Choose a period of up to one year';
      END IF;
      WITH usable AS MATERIALIZED (
        SELECT v.account_id FROM public.visible_accounts(v_ws, v_uid) v
      ), posts AS (
        SELECT p.platform, CASE WHEN p.status IN ('scheduled', 'queued', 'publishing') THEN 'scheduled' ELSE p.status END AS status
        FROM publishing_posts p
        WHERE p.workspace_id = v_ws AND p.social_account_id IN (SELECT u.account_id FROM usable u)
          AND p.status IN ('published', 'failed', 'scheduled', 'queued', 'publishing')
          AND CASE WHEN p.status = 'published' THEN coalesce(p.published_at, p.created_at)
                   WHEN p.status = 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at)
                   ELSE coalesce(p.scheduled_at, p.created_at) END >= v_from
          AND CASE WHEN p.status = 'published' THEN coalesce(p.published_at, p.created_at)
                   WHEN p.status = 'failed' THEN public.post_failed_at(p.last_retry_at, p.scheduled_at, p.created_at)
                   ELSE coalesce(p.scheduled_at, p.created_at) END < v_to
      ), followers AS (
        SELECT a.id, a.platform, coalesce(nullif(a.account_display_name, ''), a.account_username) AS name, coalesce(m.followers, 0) AS n
        FROM social_accounts a JOIN usable u ON u.account_id = a.id LEFT JOIN account_metrics m ON m.account_id = a.id
      )
      SELECT jsonb_build_object('from', v_from, 'to', v_to,
        'published', (SELECT count(*) FROM posts WHERE status = 'published'),
        'failed', (SELECT count(*) FROM posts WHERE status = 'failed'),
        'scheduled', (SELECT count(*) FROM posts WHERE status = 'scheduled'),
        'by_platform', coalesce((SELECT jsonb_agg(jsonb_build_object('platform', platform, 'published', ok, 'failed', bad, 'scheduled', later) ORDER BY ok DESC, platform)
          FROM (SELECT platform, count(*) FILTER (WHERE status = 'published') AS ok, count(*) FILTER (WHERE status = 'failed') AS bad,
                       count(*) FILTER (WHERE status = 'scheduled') AS later FROM posts GROUP BY platform) s), '[]'::jsonb),
        'accounts', (SELECT count(*) FROM followers),
        'followers', (SELECT coalesce(sum(n), 0) FROM followers),
        'top_accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'platform', platform, 'name', name, 'followers', n) ORDER BY n DESC, id)
          FROM (SELECT * FROM followers ORDER BY n DESC, id LIMIT 10) f), '[]'::jsonb))
      INTO v_result;

    ELSIF p_tool = 'list_queue_slots' THEN
      v_account := (v_args->>'account_id')::uuid;
      SELECT jsonb_build_object('account_id', v_account, 'slots', coalesce(jsonb_agg(s ORDER BY s), '[]'::jsonb))
      INTO v_result
      FROM public.next_queue_slots(v_account, v_ws, least(greatest(coalesce((v_args->>'count')::int, 5), 1), 10), now()) s;

    ELSE  -- create_draft, schedule_post
      v_account := (v_args->>'account_id')::uuid;
      v_content := btrim(coalesce(v_args->>'content', ''));
      SELECT a.platform INTO v_platform FROM social_accounts a WHERE a.id = v_account;
      IF v_platform IS NULL OR public.post_target_refusal(v_uid, v_ws, v_account) IS NOT NULL THEN
        RAISE EXCEPTION 'You cannot post to this account';
      END IF;
      IF v_content = '' THEN
        RAISE EXCEPTION 'Write the text of the post';
      END IF;
      v_max := CASE v_platform WHEN 'twitter' THEN 280 WHEN 'bluesky' THEN 300 WHEN 'threads' THEN 500 WHEN 'mastodon' THEN 500
                               WHEN 'linkedin' THEN 3000 WHEN 'telegram' THEN 4096 ELSE 10000 END;
      IF char_length(v_content) > v_max THEN
        RAISE EXCEPTION 'The text is too long for %: at most % characters', v_platform, v_max;
      END IF;
      IF coalesce(v_args->>'link_url', '') <> '' AND (char_length(v_args->>'link_url') > 2048 OR v_args->>'link_url' !~* '^https?://[^[:space:]]+$') THEN
        RAISE EXCEPTION 'Give the link as a full web address';
      END IF;
      v_at := public.mcp_arg_time(v_args, 'scheduled_at');

      IF p_tool = 'schedule_post' THEN
        IF v_platform IN ('instagram', 'pinterest', 'tiktok', 'youtube') THEN
          RAISE EXCEPTION 'Posts on % need a picture or video. Create a draft and add it in SocioVik.', v_platform;
        END IF;
        IF v_at IS NULL AND coalesce((v_args->>'use_next_slot')::boolean, false) THEN
          SELECT s INTO v_at FROM public.next_queue_slots(v_account, v_ws, 1, now() + interval '5 minutes') s LIMIT 1;
          IF v_at IS NULL THEN
            RAISE EXCEPTION 'This account has no free queue time. Give a time instead.';
          END IF;
        END IF;
        IF v_at IS NULL OR v_at < now() + interval '5 minutes' OR v_at > now() + interval '366 days' THEN
          RAISE EXCEPTION 'Choose a time at least 5 minutes from now and within a year';
        END IF;
      ELSIF v_at IS NOT NULL AND v_at > now() + interval '366 days' THEN
        RAISE EXCEPTION 'Choose a time within a year';
      END IF;

      -- The table's own guard checks again who may post where, and whether approval is needed.
      INSERT INTO publishing_posts (user_id, workspace_id, social_account_id, platform, title, content, link_url, status, scheduled_at, metadata)
      VALUES (v_uid, v_ws, v_account, v_platform, left(btrim(coalesce(v_args->>'title', '')), 200), v_content,
              coalesce(v_args->>'link_url', ''),
              CASE WHEN p_tool = 'schedule_post' AND NOT public.needs_post_approval(v_ws, v_uid) THEN 'scheduled' ELSE 'draft' END,
              v_at, jsonb_build_object('source', 'mcp', CASE WHEN v_oauth THEN 'mcp_app' ELSE 'mcp_key' END, t.id))
      RETURNING id INTO v_id;
      IF p_tool = 'schedule_post' AND public.needs_post_approval(v_ws, v_uid) THEN
        PERFORM public.submit_posts_for_approval(ARRAY[v_id]);
      END IF;
      SELECT jsonb_build_object('id', p.id, 'platform', p.platform, 'scheduled_at', p.scheduled_at,
          'state', CASE WHEN p.status IN ('scheduled', 'queued') THEN 'scheduled' WHEN p.approval_status = 'pending' THEN 'waiting' ELSE 'draft' END)
      INTO v_result FROM publishing_posts p WHERE p.id = v_id;
    END IF;

    RETURN jsonb_build_object('result', v_result);
  EXCEPTION
    WHEN raise_exception THEN
      RETURN jsonb_build_object('error', SQLERRM, 'code', CASE WHEN SQLERRM IN ('Not allowed', 'You cannot post to this account', 'This post needs approval first') THEN 'denied' ELSE 'input' END);
    WHEN invalid_text_representation OR invalid_datetime_format OR numeric_value_out_of_range OR datetime_field_overflow THEN
      RETURN jsonb_build_object('error', 'Some of the input is not valid', 'code', 'input');
    WHEN OTHERS THEN
      RETURN jsonb_build_object('error', 'Could not do this. Try again.', 'code', 'failed');
  END;
END $$;

REVOKE ALL ON FUNCTION public.mcp_oauth_redirect_ok(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_oauth_redirect_matches(text[], text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_oauth_scopes(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_oauth_consent_info(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mcp_oauth_approve(uuid, text, text, uuid, text[], text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_mcp_oauth_grants(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_mcp_oauth_grant(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mcp_oauth_register(text, text[], text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_oauth_exchange_code(text, uuid, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_oauth_refresh(text, uuid, text[], text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_oauth_revoke_token(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mcp_call(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_consent_info(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_approve(uuid, text, text, uuid, text[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_mcp_oauth_grants(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_mcp_oauth_grant(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_register(text, text[], text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_exchange_code(text, uuid, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_refresh(text, uuid, text[], text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_revoke_token(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mcp_call(text, text, jsonb) TO service_role;
