DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ai_content_library'
    AND policyname='ai_content_library_team_delete' AND cmd='DELETE'
    AND qual LIKE '%library_can(workspace_id, auth.uid(), true)%') THEN
    RAISE EXCEPTION 'FAIL: team delete policy missing';
  END IF;
  RAISE NOTICE 'PASS 1/1';
END $$;
