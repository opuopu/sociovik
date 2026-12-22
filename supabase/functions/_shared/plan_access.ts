// Trial and lock state of a user's plan (ADR-014). The rules live in the database
// function plan_access_state (migration 20261222170000_new_pricing.sql); this file only
// reads its answer. Anything that is not a clear answer counts as locked.

export type AccessState = "paid" | "trial" | "member" | "locked";

export interface PlanAccess {
  state: AccessState;
  /** Plan whose limits apply; null when locked or when a team owner's plan applies. */
  plan: string | null;
  trialEndsAt: string | null;
  /** Whole days left in the trial, rounded up; 0 outside a trial. */
  trialDaysLeft: number;
  canPublish: boolean;
  canUseAi: boolean;
}

/** Error text the database returns when a locked user tries to use AI. */
export const PLAN_REQUIRED = "plan_required";
export const LOCKED_MESSAGE = "Your free trial has ended. Choose a plan to keep publishing and using AI.";

const STATES: AccessState[] = ["paid", "trial", "member", "locked"];

export const LOCKED: PlanAccess = {
  state: "locked",
  plan: null,
  trialEndsAt: null,
  trialDaysLeft: 0,
  canPublish: false,
  canUseAi: false,
};

/** Turns the database answer into PlanAccess. An unknown shape is locked. */
export function parsePlanAccess(data: unknown): PlanAccess {
  if (typeof data !== "object" || data === null) return LOCKED;
  const d = data as Record<string, unknown>;
  const state = STATES.find((s) => s === d.state);
  if (!state || state === "locked") return { ...LOCKED, trialEndsAt: typeof d.trial_ends_at === "string" ? d.trial_ends_at : null };
  const days = Number(d.trial_days_left);
  return {
    state,
    plan: typeof d.plan === "string" ? d.plan : null,
    trialEndsAt: typeof d.trial_ends_at === "string" ? d.trial_ends_at : null,
    trialDaysLeft: state === "trial" && Number.isInteger(days) && days > 0 ? days : 0,
    canPublish: d.can_publish === true,
    canUseAi: d.can_use_ai === true,
  };
}

/** Reads a user's state. A failed read is locked, so nothing is given on a guess. */
// deno-lint-ignore no-explicit-any
export async function readPlanAccess(db: any, userId: string): Promise<PlanAccess> {
  try {
    const { data, error } = await db.rpc("plan_access_state", { p_user_id: userId });
    return error ? LOCKED : parsePlanAccess(data);
  } catch {
    return LOCKED;
  }
}
