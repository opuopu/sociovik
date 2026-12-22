// Workspace security checks for edge functions (ADR-029): two-factor sign in required per
// workspace, and the plan's social account limit. The rules live in the database
// (migration 20261223230000_security_enforce.sql); the server checks them early so the
// user gets a clear message, and the database refuses the same things as a backstop.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const MFA_REQUIRED = "Two-factor sign in is required in this workspace. Set it up in Settings.";
export const LOCKED_LIMIT = "Choose a plan to connect more accounts";

/**
 * The `aal` claim of a bearer token. Only call this after auth.getUser() accepted the same
 * token: the signature is not checked here. Anything unreadable is "aal1".
 */
export function tokenAal(authHeader: string | null | undefined): "aal1" | "aal2" {
  const token = (authHeader ?? "").replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1];
  if (!part) return "aal1";
  try {
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(json)?.aal === "aal2" ? "aal2" : "aal1";
  } catch {
    return "aal1";
  }
}

/** True when the workspace asks for two-factor and the session has not passed the code step. */
export async function mfaBlocked(admin: SupabaseClient, workspaceId: string | null | undefined, aal: string): Promise<boolean> {
  if (!workspaceId || aal === "aal2") return false;
  const { data, error } = await admin.from("workspaces").select("require_mfa").eq("id", workspaceId).maybeSingle();
  // A failed read blocks: nothing is given on a guess.
  if (error) return true;
  return data?.require_mfa === true;
}

export interface AccountLimit {
  allowed: number | null;
  used: number;
  locked: boolean;
}

/** Reads the database answer. An unknown shape is treated as locked. */
export function parseAccountLimit(data: unknown): AccountLimit {
  if (typeof data !== "object" || data === null) return { allowed: 0, used: 0, locked: true };
  const d = data as Record<string, unknown>;
  const used = Number.isSafeInteger(d.used) && (d.used as number) >= 0 ? d.used as number : 0;
  if (d.locked === true) return { allowed: 0, used, locked: true };
  if (d.allowed === null) return { allowed: null, used, locked: false };
  if (!Number.isSafeInteger(d.allowed) || (d.allowed as number) < 0) return { allowed: 0, used, locked: true };
  return { allowed: d.allowed as number, used, locked: false };
}

/** The message for a refused new account, or null when one more account fits. */
export function accountLimitRefusal(limit: AccountLimit): string | null {
  if (limit.locked) return LOCKED_LIMIT;
  if (limit.allowed === null || limit.used < limit.allowed) return null;
  return `Your plan allows ${limit.allowed} accounts. Remove an account or upgrade the plan to connect more.`;
}

/** Checks whether the person may add one more account (private, or in the workspace). */
export async function checkAccountLimit(admin: SupabaseClient, userId: string, workspaceId: string | null): Promise<string | null> {
  const { data, error } = await admin.rpc("social_account_limit", { p_user_id: userId, p_workspace_id: workspaceId });
  if (error) return "Could not check your plan. Try again.";
  return accountLimitRefusal(parseAccountLimit(data));
}

/** A refusal with a message that is safe to show. */
export class WorkspaceSecurityError extends Error {
  code: "mfa_required" | "account_limit";
  status = 403;
  constructor(code: "mfa_required" | "account_limit", message: string) {
    super(message);
    this.name = "WorkspaceSecurityError";
    this.code = code;
  }
}

/** Throws when the workspace asks for two-factor and this session has not passed the code step. */
export async function requireWorkspaceMfa(admin: SupabaseClient, workspaceId: string | null | undefined, authHeader: string | null): Promise<void> {
  if (await mfaBlocked(admin, workspaceId, tokenAal(authHeader))) throw new WorkspaceSecurityError("mfa_required", MFA_REQUIRED);
}

/** Throws when a new account would go over the plan. A reconnect (an existing row) never counts. */
export async function requireAccountRoom(admin: SupabaseClient, userId: string, workspaceId: string | null, existing: unknown): Promise<void> {
  if (existing) return;
  const refusal = await checkAccountLimit(admin, userId, workspaceId);
  if (refusal) throw new WorkspaceSecurityError("account_limit", refusal);
}
