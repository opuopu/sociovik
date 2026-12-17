-- Uploaded post media. Files are public by link because Instagram, Facebook,
-- YouTube and others download them from the URL; names are random and nobody
-- can list another user's files. Objects live under <user id>/<random>.<ext>.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('post-media', 'post-media', true, 52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS post_media_insert_own ON storage.objects;
CREATE POLICY post_media_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'post-media' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS post_media_delete_own ON storage.objects;
CREATE POLICY post_media_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'post-media' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- The Storage API can only delete rows the caller can also read, so owners may
-- read their own folder. Public links do not use this policy.
DROP POLICY IF EXISTS post_media_select_own ON storage.objects;
CREATE POLICY post_media_select_own ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'post-media' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- No UPDATE policy on purpose: a file cannot be overwritten or moved after upload.
