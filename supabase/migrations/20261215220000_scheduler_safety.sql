/*
  # Scheduler safety: never post twice after a killed run

  publishing_queue.final_call_at is set by the scheduler right before the request
  that makes a post public, and cleared when the network refused the post and a
  retry is planned. A 'processing' row that is claimed again with this value set
  ends as failed ("may already be live") and is not sent again.

  Apply this BEFORE deploying the scheduler function: without the column the
  scheduler claims nothing. Idempotent. RLS is unchanged (users can only read).
*/
ALTER TABLE public.publishing_queue
  ADD COLUMN IF NOT EXISTS final_call_at timestamptz;

COMMENT ON COLUMN public.publishing_queue.final_call_at IS
  'When the request that makes the post public was started. Set by the scheduler only.';
