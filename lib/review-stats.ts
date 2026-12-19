// One definition of the review figures, shared by the Review Center pages.
// Request statuses are those allowed by the database: pending, sent, delivered, opened, clicked, reviewed, bounced, failed.

/** A request is sent once the message went out, whatever the customer did next. Pending, failed and bounced are not. */
export const SENT_STATUSES: string[] = ['sent', 'delivered', 'opened', 'clicked', 'reviewed'];
const OPENED_STATUSES = ['opened', 'clicked', 'reviewed'];
const CLICKED_STATUSES = ['clicked', 'reviewed'];

export const NOT_TRACKED = 'Not tracked yet';

/** A percentage with one decimal, or '0' when there is nothing to divide by. */
export function percentOf(part: number, whole: number): string {
  return whole > 0 ? ((part / whole) * 100).toFixed(1) : '0';
}

export interface CampaignSends { channel: string | null; sent_count: number | null; send_started_at: string | null }

/** Emails the server really sent. Without send_started_at, sent_count dates from before sending existed and is not real. */
export function campaignSent(c: CampaignSends): number {
  return c.send_started_at ? c.sent_count ?? 0 : 0;
}

/** Sent messages per channel. Channels without any are left out. */
export function sentByChannel(campaigns: CampaignSends[]): { name: string; value: number }[] {
  const totals = new Map<string, number>();
  for (const c of campaigns) {
    const name = c.channel ?? 'email';
    totals.set(name, (totals.get(name) ?? 0) + campaignSent(c));
  }
  return Array.from(totals, ([name, value]) => ({ name, value })).filter((t) => t.value > 0);
}

export interface RequestCounts {
  total: number;
  sent: number;
  reviewed: number;
  pending: number;
  opened?: number;
  clicked?: number;
}

export function countRequests(requests: { status: string | null }[]): Required<RequestCounts> {
  const count = (statuses: string[]) => requests.filter((r) => r.status !== null && statuses.includes(r.status)).length;
  return {
    total: requests.length,
    sent: count(SENT_STATUSES),
    opened: count(OPENED_STATUSES),
    clicked: count(CLICKED_STATUSES),
    reviewed: count(['reviewed']),
    pending: count(['pending']),
  };
}

export interface ReviewFigures {
  sent: number;
  /** null means the figure is not tracked. It is never shown as 0. */
  opened: number | null;
  clicked: number | null;
  reviewed: number | null;
  pending: number | null;
  openRate: string | null;
  clickRate: string | null;
  reviewRate: string | null;
}

/** Uses the request rows once there are any. Until then only the campaigns' sent counts are known. */
export function reviewFigures(campaigns: CampaignSends[], requests: RequestCounts): ReviewFigures {
  if (requests.total === 0) {
    return {
      sent: campaigns.reduce((sum, c) => sum + campaignSent(c), 0),
      opened: null, clicked: null, reviewed: null, pending: null,
      openRate: null, clickRate: null, reviewRate: null,
    };
  }
  const { sent, reviewed, pending, opened = null, clicked = null } = requests;
  return {
    sent, opened, clicked, reviewed, pending,
    openRate: opened === null ? null : percentOf(opened, sent),
    clickRate: opened === null || clicked === null ? null : percentOf(clicked, opened),
    reviewRate: percentOf(reviewed, sent),
  };
}
