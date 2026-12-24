// Feature comparison of the pricing page. Plans differ only in the limits of plan_limits (ADR-014);
// a feature that needs other people is off where the plan has no seats for them.
import { formatLimit, type PlanLimits } from './pricing';

/** true: included, false: not included, text: the limit. */
export type FeatureValue = boolean | string;

export interface FeatureRow {
  label: string;
  value: (l: PlanLimits) => FeatureValue;
  enterprise: FeatureValue;
}

export interface FeatureGroup { id: string; title: string; rows: FeatureRow[] }

const all = (label: string): FeatureRow => ({ label, value: () => true, enterprise: true });
const limit = (label: string, value: FeatureRow['value']): FeatureRow => ({ label, value, enterprise: 'Custom' });
const team = (label: string): FeatureRow => ({ label, value: (l) => l.team_members !== 1, enterprise: true });
const enterpriseOnly = (label: string): FeatureRow => ({ label, value: () => false, enterprise: true });

export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: 'publishing',
    title: 'Publishing',
    rows: [
      all('Composer for several accounts'),
      all('Scheduling and posting queue'),
      all('Content calendar'),
      all('Drafts and post templates'),
      limit('Bulk scheduling per batch', (l) => formatLimit(l.bulk_schedule_batch)),
      limit('RSS feeds', (l) => formatLimit(l.rss_feeds)),
      all('Link shortening'),
      all('Watermark on images'),
    ],
  },
  {
    id: 'accounts-team',
    title: 'Accounts & team',
    rows: [
      limit('Social accounts', (l) => formatLimit(l.social_accounts)),
      limit('Team members', (l) => formatLimit(l.team_members)),
      limit('Workspaces', (l) => formatLimit(l.workspaces)),
      team('Roles and permissions'),
      limit('Storage', (l) => formatLimit(l.storage_gb, 'gb')),
      limit('Brand kits', (l) => formatLimit(l.brand_kits)),
    ],
  },
  {
    id: 'analytics',
    title: 'Analytics & reports',
    rows: [
      all('Post and account analytics'),
      limit('Analytics history', (l) => formatLimit(l.analytics_retention_months, 'months')),
      all('PDF and CSV reports'),
      all('Custom report templates'),
      all('Your own branding on reports'),
    ],
  },
  {
    id: 'ai',
    title: 'AI',
    rows: [
      limit('AI tokens per month', (l) => formatLimit(l.monthly_ai_tokens)),
      limit('AI token bank', (l) => formatLimit(l.ai_token_bank_cap)),
      all('Captions and post copy'),
      all('Image, video and audio generation'),
      all('AI agents'),
    ],
  },
  {
    id: 'collaboration',
    title: 'Collaboration',
    rows: [
      all('Social inbox'),
      team('Internal approvals'),
      team('Comments and tasks'),
      limit('Client reviewer seats', (l) => (l.reviewer_seats === 0 ? false : formatLimit(l.reviewer_seats))),
    ],
  },
  {
    id: 'support',
    title: 'Support',
    rows: [
      all('Help Center'),
      all('Live chat support'),
      enterpriseOnly('Priority support'),
      enterpriseOnly('Help with setup and onboarding'),
    ],
  },
];
