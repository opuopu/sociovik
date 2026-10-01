import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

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
  billing_cycle: string;
  current_period_start: string;
  current_period_end: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export const PLAN_CONFIG: Record<Plan, {
  name: string;
  priceUSD: number;
  priceINR: number;
  price: number; // in paise
  tokenBank: number;
  dailyTokens: number;
  monthlyTokens: number;
  simultaneousGenerations: number;
  queueLimit: number;
  privateCreations: boolean;
  unlimitedCollections: boolean;
  personalAIModels: number;
  topUpEnabled: boolean;
  relaxedImageGen: boolean;
  relaxedVideoGen: boolean;
  features: string[];
  razorpayPlanId?: string;
}> = {
  free: {
    name: 'Free',
    priceUSD: 0,
    priceINR: 0,
    price: 0,
    tokenBank: 150,
    dailyTokens: 150,
    monthlyTokens: 0,
    simultaneousGenerations: 1,
    queueLimit: 1,
    privateCreations: false,
    unlimitedCollections: false,
    personalAIModels: 0,
    topUpEnabled: false,
    relaxedImageGen: false,
    relaxedVideoGen: false,
    features: [
      '150 Fast Tokens per day',
      'Token Bank: 150',
      'Public creations',
      'Presets enabled',
      'Basic quality',
      '1 personal collection',
    ],
  },
  essential: {
    name: 'Essential',
    priceUSD: 12,
    priceINR: 999,
    price: 99900,
    tokenBank: 25500,
    dailyTokens: 0,
    monthlyTokens: 8500,
    simultaneousGenerations: 2,
    queueLimit: 5,
    privateCreations: true,
    unlimitedCollections: true,
    personalAIModels: 10,
    topUpEnabled: true,
    relaxedImageGen: false,
    relaxedVideoGen: false,
    features: [
      '8,500 Fast Tokens/month',
      'Token Bank: 25,500',
      'Private creations',
      'Enhanced quality',
      'Unlimited collections',
      '10 personal AI models',
      '2 simultaneous generations',
      'Top-up tokens enabled',
    ],
  },
  premium: {
    name: 'Premium',
    priceUSD: 30,
    priceINR: 2499,
    price: 249900,
    tokenBank: 75000,
    dailyTokens: 0,
    monthlyTokens: 25000,
    simultaneousGenerations: 3,
    queueLimit: 10,
    privateCreations: true,
    unlimitedCollections: true,
    personalAIModels: 20,
    topUpEnabled: true,
    relaxedImageGen: true,
    relaxedVideoGen: false,
    features: [
      '25,000 Fast Tokens/month',
      'Token Bank: 75,000',
      'Private creations',
      'Enhanced quality',
      'Unlimited collections',
      '20 personal AI models',
      '3 simultaneous generations',
      'Queue limit: 10',
      'Top-up tokens enabled',
      'Unlimited relaxed image generation',
    ],
  },
  ultimate: {
    name: 'Ultimate',
    priceUSD: 60,
    priceINR: 4999,
    price: 499900,
    tokenBank: 180000,
    dailyTokens: 0,
    monthlyTokens: 60000,
    simultaneousGenerations: 6,
    queueLimit: 20,
    privateCreations: true,
    unlimitedCollections: true,
    personalAIModels: 50,
    topUpEnabled: true,
    relaxedImageGen: true,
    relaxedVideoGen: true,
    features: [
      '60,000 Fast Tokens/month',
      'Token Bank: 180,000',
      'Private creations',
      'Enhanced quality',
      'Unlimited collections',
      '50 personal AI models',
      '6 simultaneous generations',
      'Queue limit: 20',
      'Top-up tokens enabled',
      'Unlimited relaxed image generation',
      'Unlimited relaxed video generation',
    ],
  },
};
