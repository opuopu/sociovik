-- Uploads up to 1 GB per file. The project-wide Storage limit must be at least
-- this high (Storage settings, paid plan), otherwise the lower one applies.
UPDATE storage.buckets SET file_size_limit = 1073741824 WHERE id = 'post-media';
