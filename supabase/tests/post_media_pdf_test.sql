-- Checks for 20261224010000_post_media_pdf.sql. Always ends by raising the results, so nothing is saved.
DO $$
DECLARE types text[];
BEGIN
  SELECT allowed_mime_types INTO types FROM storage.buckets WHERE id = 'post-media';
  RAISE EXCEPTION 'TEST_RESULTS %', json_build_array(
    json_build_object('n', 'post-media takes PDF', 'ok', 'application/pdf' = ANY (types), 'd', ''),
    json_build_object('n', 'PDF is listed once', 'ok', array_length(array_positions(types, 'application/pdf'), 1) = 1, 'd', ''),
    json_build_object('n', 'images and videos still allowed', 'ok', types @> ARRAY['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime', 'audio/mpeg'], 'd', ''),
    json_build_object('n', 'size limit unchanged', 'ok', (SELECT file_size_limit FROM storage.buckets WHERE id = 'post-media') = 1073741824, 'd', ''));
END $$;
