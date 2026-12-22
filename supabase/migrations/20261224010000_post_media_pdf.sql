SET LOCAL lock_timeout = '5s';
-- LinkedIn document posts (T-455): the post-media bucket also takes PDF files.
-- The PDF link is kept in publishing_posts.metadata.linkedin.document. Additive only.
UPDATE storage.buckets SET allowed_mime_types = array_append(allowed_mime_types, 'application/pdf')
WHERE id = 'post-media' AND NOT ('application/pdf' = ANY (allowed_mime_types));
