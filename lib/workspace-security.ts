// Two-factor sign in required per workspace (ADR-029). Kept free of Supabase and React so it can be tested.
import type { AalState } from './mfa';

/** True when the workspace asks every member for two-factor sign in. */
export function workspaceRequiresMfa(workspace: unknown): boolean {
  return typeof workspace === 'object' && workspace !== null && (workspace as { require_mfa?: unknown }).require_mfa === true;
}

/**
 * Whether the person may use this workspace now. The code step for people who already have
 * two-factor is handled by the sign-in guard; this covers people who have not set it up.
 * An unknown level counts as not passed.
 */
export function workspaceMfaGate(workspace: unknown, aal: AalState | null | undefined): 'allow' | 'setup' {
  if (!workspaceRequiresMfa(workspace)) return 'allow';
  return aal?.currentLevel === 'aal2' ? 'allow' : 'setup';
}

/** Owner and admins may change the setting, and only after passing the code step themselves. */
export function canChangeMfaSetting(role: string | null, isOwner: boolean, aal: AalState | null | undefined): { allowed: boolean; reason: string | null } {
  if (!isOwner && role !== 'admin') return { allowed: false, reason: 'Only the owner and admins can change this.' };
  if (aal?.currentLevel !== 'aal2') return { allowed: false, reason: 'Turn on two-factor for your own sign in first.' };
  return { allowed: true, reason: null };
}

/** A short message for a database refusal. */
export function mfaSettingError(message: string | null | undefined): string {
  const m = message ?? '';
  if (m.includes('Turn on two-factor')) return 'Turn on two-factor for your own sign in first.';
  if (m.includes('Not allowed')) return 'Only the owner and admins can change this.';
  return 'Could not save. Try again.';
}
