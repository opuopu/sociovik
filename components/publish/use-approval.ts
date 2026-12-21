'use client';

import { useWorkspace } from '@/lib/workspace-context';
import { needsApproval } from '@/lib/team-access';

/**
 * Does a post of the signed-in member wait for an approver? `permissions` is added to the
 * workspace context separately, so it is read without assuming it exists yet.
 * `ready` is false until the role is known: nothing may be sent before that.
 */
export function useNeedsApproval(): { needs: boolean; ready: boolean } {
  const ctx = useWorkspace() as unknown as { workspace: { id: string } | null; role: string | null; permissions?: string[] };
  const ready = !!ctx.workspace && !!ctx.role;
  const needs = !!ctx.workspace && needsApproval(ctx.role, ctx.permissions ?? []);
  return { needs, ready };
}
