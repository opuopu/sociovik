-- Tumblr as a network. Old CHECK constraints list the platforms a row may have
-- (social_accounts_platform_check and others of the same kind). Where such a list still
-- exists and has no 'tumblr', it gets it. Every other value stays, so no row is refused.
-- A database without these constraints is left as it is.
DO $$
DECLARE
  c record;
  def text;
BEGIN
  FOR c IN
    SELECT con.conname, con.conrelid::regclass AS tbl, pg_get_constraintdef(con.oid) AS def
    FROM pg_constraint con
    WHERE con.contype = 'c'
      AND con.connamespace = 'public'::regnamespace
      AND con.conname LIKE '%platform\_check'
  LOOP
    -- Only lists of social networks, written as platform = ANY (ARRAY[...]).
    IF c.def NOT LIKE '%''instagram''%' OR c.def LIKE '%''tumblr''%' OR c.def NOT LIKE '%ARRAY[%' THEN
      CONTINUE;
    END IF;
    def := regexp_replace(c.def, 'ARRAY\[', 'ARRAY[''tumblr''::text, ');
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', c.tbl, c.conname, def);
  END LOOP;
END $$;
