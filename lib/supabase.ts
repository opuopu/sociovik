import { createClient } from '@supabase/supabase-js';
import { recoveryTokenFromHash } from './password-recovery';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Read before the client starts, because the client removes the link data from the URL.
export const recoveryLinkToken = typeof window === 'undefined' ? null : recoveryTokenFromHash(window.location.hash);

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export type Plan = 'free' | 'essential' | 'premium' | 'ultimate';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string;
  plan: Plan;
  token_bank: number;
  tokens_used_today: number;
  tokens_used_this_month: number;
  last_daily_reset: string | null;
  last_monthly_reset: string | null;
  is_admin: boolean;
  automation_enabled: boolean;
  simultaneous_generations: number;
  /** End of the 14-day free trial (ADR-014). */
  trial_ends_at: string | null;
  /** Plan whose limits apply during the trial. */
  trial_plan: 'essential' | 'premium' | 'ultimate' | null;
  created_at: string;
  updated_at: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  razorpay_subscription_id: string | null;
  razorpay_customer_id: string | null;
  plan: Plan;
  status: 'active' | 'cancelled' | 'paused' | 'expired' | 'pending';
  amount: number;
  currency: string;
  billing_cycle: 'monthly' | 'yearly' | string;
  current_period_start: string;
  current_period_end: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Plans as shown in the app (ADR-014, ADR-036). Prices include 18% GST, in paise; the server charges
 * from PLAN_BASE_PRICES and the pricing page reads plan_limits. `free` means no paid plan:
 * the user is in the 14-day trial or locked.
 */
export const PLAN_CONFIG: Record<Plan, {
  name: string;
  /** Monthly price, GST included, in paise. */
  price: number;
  /** Yearly bill, GST included, in paise. */
  yearlyPrice: number;
  tokenBank: number;
  monthlyTokens: number;
  features: string[];
}> = {
  free: {
    name: 'Free trial',
    price: 0,
    yearlyPrice: 0,
    tokenBank: 1000,
    monthlyTokens: 0,
    features: ['14-day free trial', '1,000 AI tokens during the trial'],
  },
  essential: {
    name: 'Essential',
    price: 159900,
    yearlyPrice: 1534800,
    tokenBank: 30000,
    monthlyTokens: 10000,
    features: ['10 social accounts', '1 team member', '2 workspaces', '10,000 AI tokens a month', '20 GB storage'],
  },
  premium: {
    name: 'Professional',
    price: 399900,
    yearlyPrice: 3838800,
    tokenBank: 90000,
    monthlyTokens: 30000,
    features: ['30 social accounts', '5 team members', '10 workspaces', '30,000 AI tokens a month', '100 GB storage'],
  },
  ultimate: {
    name: 'Agency',
    price: 859900,
    yearlyPrice: 8254800,
    tokenBank: 270000,
    monthlyTokens: 90000,
    features: ['100 social accounts', '10 team members', 'Unlimited workspaces', '90,000 AI tokens a month', '300 GB storage'],
  },
};
