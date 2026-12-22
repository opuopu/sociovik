SET LOCAL lock_timeout = '5s';
/*
  Calendar notes and calendar settings (ADR-021, task T-443). Additive. Not applied by the task.

  - calendar_notes: a short note on a date, shown on the calendar of the workspace.
    Read: members with the publish right. Write: the author only, in a workspace where the author has that right.
  - calendar_settings: one row per person (date format, 12/24 h, first day of week, time zone, holiday country,
    confirm on drag-and-drop). Read and write: that person only.
*/

CREATE TABLE IF NOT EXISTS public.calendar_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  note_date date NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calendar_notes_ws_date_idx ON public.calendar_notes (workspace_id, note_date);

CREATE TABLE IF NOT EXISTS public.calendar_settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object' AND pg_column_size(settings) < 2000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.touch_calendar_row()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE OR REPLACE TRIGGER calendar_notes_touch BEFORE UPDATE ON public.calendar_notes
  FOR EACH ROW EXECUTE FUNCTION public.touch_calendar_row();
CREATE OR REPLACE TRIGGER calendar_settings_touch BEFORE UPDATE ON public.calendar_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_calendar_row();

ALTER TABLE public.calendar_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cn_select ON public.calendar_notes;
DROP POLICY IF EXISTS cn_insert ON public.calendar_notes;
DROP POLICY IF EXISTS cn_update ON public.calendar_notes;
DROP POLICY IF EXISTS cn_delete ON public.calendar_notes;
CREATE POLICY cn_select ON public.calendar_notes FOR SELECT TO authenticated
  USING (workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY cn_insert ON public.calendar_notes FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY cn_update ON public.calendar_notes FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND workspace_id IN (SELECT public.my_workspaces('publish')))
  WITH CHECK (user_id = auth.uid() AND workspace_id IN (SELECT public.my_workspaces('publish')));
CREATE POLICY cn_delete ON public.calendar_notes FOR DELETE TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS cs_select ON public.calendar_settings;
DROP POLICY IF EXISTS cs_insert ON public.calendar_settings;
DROP POLICY IF EXISTS cs_update ON public.calendar_settings;
CREATE POLICY cs_select ON public.calendar_settings FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY cs_insert ON public.calendar_settings FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY cs_update ON public.calendar_settings FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.calendar_notes, public.calendar_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.calendar_notes TO authenticated;
GRANT INSERT (workspace_id, note_date, body) ON public.calendar_notes TO authenticated;
GRANT UPDATE (note_date, body) ON public.calendar_notes TO authenticated;
GRANT SELECT ON public.calendar_settings TO authenticated;
GRANT INSERT (settings) ON public.calendar_settings TO authenticated;
GRANT UPDATE (settings) ON public.calendar_settings TO authenticated;
GRANT ALL ON public.calendar_notes, public.calendar_settings TO service_role;
