const N8N_BASE_URL = process.env.NEXT_PUBLIC_N8N_BASE_URL || 'https://edworldadvertising.app.n8n.cloud/mcp-server/http';
const N8N_API_KEY = process.env.N8N_API_KEY || '';

export interface N8nResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode?: number;
}

async function callWebhook<T = unknown>(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs = 15000
): Promise<N8nResponse<T>> {
  const url = `${N8N_BASE_URL}/webhook/${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${N8N_API_KEY}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { success: false, error: text || `HTTP ${res.status}`, statusCode: res.status };
    }

    const data = await res.json().catch(() => ({}));
    return { success: true, data: data as T, statusCode: res.status };
  } catch (err: unknown) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      return { success: false, error: 'Request timed out after ' + timeoutMs / 1000 + 's' };
    }
    return { success: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

// ─── Social Account Webhooks ─────────────────────────────────────────────────

export function n8nSocialConnect(payload: {
  user_id: string;
  platform: string;
  account_id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  brand_id?: string;
}) {
  return callWebhook('social-connect', payload);
}

export function n8nSocialDisconnect(payload: {
  user_id: string;
  platform: string;
  account_id: string;
}) {
  return callWebhook('social-disconnect', payload);
}

// ─── Publish ─────────────────────────────────────────────────────────────────

export function n8nPublish(payload: {
  post_id: string;
  user_id: string;
  content: string;
  image_urls?: string[];
  video_urls?: string[];
  selected_platforms: string[];
  selected_account_ids: string[];
  link_url?: string;
}) {
  return callWebhook('publish', payload);
}

// ─── Schedule ────────────────────────────────────────────────────────────────

export function n8nSchedule(payload: {
  post_id: string;
  user_id: string;
  content: string;
  platform: string;
  scheduled_at: string;
  media_urls?: string[];
  recurring?: boolean;
  recurrence_rule?: string;
}) {
  return callWebhook('schedule', payload);
}

// ─── Approval Workflow ───────────────────────────────────────────────────────

export type ApprovalAction = 'submit' | 'approve' | 'reject';

export function n8nApproval(payload: {
  post_id: string;
  user_id: string;
  action: ApprovalAction;
  reviewer_id?: string;
  notes?: string;
}) {
  return callWebhook('approval', payload);
}

// ─── Email Notifications ─────────────────────────────────────────────────────

export type EmailType =
  | 'welcome'
  | 'verification'
  | 'password_reset'
  | 'payment_success'
  | 'payment_failure'
  | 'subscription_renewal'
  | 'post_published'
  | 'post_failed'
  | 'account_expiry_warning';

export function n8nSendEmail(payload: {
  to: string;
  type: EmailType;
  user_id?: string;
  metadata?: Record<string, unknown>;
}) {
  return callWebhook('send-email', payload);
}

// ─── Media Processing ────────────────────────────────────────────────────────

export function n8nMediaProcess(payload: {
  user_id: string;
  media_url: string;
  media_type: 'image' | 'video';
  operation?: string;
  content_library_id?: string;
}) {
  return callWebhook('media-process', payload);
}

// ─── Backup ──────────────────────────────────────────────────────────────────

export function n8nBackup(payload: { user_id?: string; scope?: string }) {
  return callWebhook('backup', payload);
}

// ─── Reports ─────────────────────────────────────────────────────────────────

export function n8nReports(payload: {
  user_id?: string;
  report_type?: string;
  date_from?: string;
  date_to?: string;
}) {
  return callWebhook('reports', payload);
}

// ─── Health Check ────────────────────────────────────────────────────────────

export async function n8nHealthCheck(): Promise<{
  reachable: boolean;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  const result = await callWebhook('backup', { ping: true }, 8000);
  const latencyMs = Date.now() - start;
  // A 404 on the backup endpoint still means n8n is reachable
  const reachable = result.success || (result.statusCode !== undefined && result.statusCode < 500);
  return { reachable, latencyMs, error: reachable ? undefined : result.error };
}
