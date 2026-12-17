-- Contact form messages. Visitors can only submit through submit_contact_message;
-- only admins can read messages or change their status.

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 5000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_messages_created_idx ON public.contact_messages (created_at DESC);
CREATE INDEX IF NOT EXISTS contact_messages_email_idx ON public.contact_messages (email, created_at DESC);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (status) ON public.contact_messages TO authenticated;
GRANT ALL ON public.contact_messages TO service_role;

DROP POLICY IF EXISTS cm_admin_select ON public.contact_messages;
DROP POLICY IF EXISTS cm_admin_update ON public.contact_messages;
CREATE POLICY cm_admin_select ON public.contact_messages FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY cm_admin_update ON public.contact_messages FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- p_website is a honeypot: the form hides it, so only bots fill it in. It is refused
-- with an error, not a fake success, so a person whose browser autofills it is told.
CREATE OR REPLACE FUNCTION public.submit_contact_message(
  p_name text, p_email text, p_subject text, p_message text, p_website text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_name text := btrim(COALESCE(p_name, ''), E' \t\r\n');
  v_email text := lower(btrim(COALESCE(p_email, ''), E' \t\r\n'));
  v_subject text := btrim(COALESCE(p_subject, ''), E' \t\r\n');
  v_message text := btrim(COALESCE(p_message, ''), E' \t\r\n');
BEGIN
  IF COALESCE(p_website, '') <> '' THEN RAISE EXCEPTION 'Your message could not be accepted'; END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 100 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Enter your name (up to 100 characters)';
  END IF;
  IF char_length(v_email) NOT BETWEEN 3 AND 254
     OR v_email !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' THEN
    RAISE EXCEPTION 'Enter a valid email address';
  END IF;
  IF char_length(v_subject) NOT BETWEEN 1 AND 200 OR v_subject ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Enter a subject (up to 200 characters)';
  END IF;
  IF char_length(v_message) NOT BETWEEN 10 AND 5000 THEN
    RAISE EXCEPTION 'Enter a message between 10 and 5000 characters';
  END IF;

  -- One submit at a time, so parallel requests cannot slip past the limits.
  PERFORM pg_advisory_xact_lock(hashtext('submit_contact_message'));
  IF (SELECT count(*) FROM contact_messages WHERE email = v_email AND created_at > now() - interval '1 hour') >= 3 THEN
    RAISE EXCEPTION 'You have sent several messages recently. Please try again in an hour';
  END IF;
  IF (SELECT count(*) FROM contact_messages WHERE created_at > now() - interval '1 hour') >= 100 THEN
    RAISE EXCEPTION 'We are receiving too many messages right now. Please try again later';
  END IF;

  INSERT INTO contact_messages (name, email, subject, message) VALUES (v_name, v_email, v_subject, v_message);
END $$;
REVOKE ALL ON FUNCTION public.submit_contact_message(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_contact_message(text, text, text, text, text) TO anon, authenticated;
