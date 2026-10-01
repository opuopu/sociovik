/*
  # AI Provider Stats RPC Function

  Adds a helper function to atomically increment provider usage statistics
  when a generation completes. Called from the ai-generate edge function.
*/

CREATE OR REPLACE FUNCTION increment_provider_stats(
  p_slug text,
  p_tokens integer,
  p_latency integer
)
RETURNS void AS $$
BEGIN
  UPDATE ai_providers
  SET
    total_requests = total_requests + 1,
    total_tokens_consumed = total_tokens_consumed + p_tokens,
    avg_latency_ms = ((avg_latency_ms * total_requests) + p_latency) / (total_requests + 1)
  WHERE slug = p_slug;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
