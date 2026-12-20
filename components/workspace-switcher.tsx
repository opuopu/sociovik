'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useWorkspace } from '@/lib/workspace-context';
import { PlanBadge } from '@/components/ux/plan-badge';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { CreateWorkspaceModal } from './workspace-create-modal';
import { focusOnDark, focusOnLight } from './shell/nav-link';
import { ChevronDown, Check, Plus, Settings, UserPlus } from 'lucide-react';

interface WorkspaceMarkProps {
  name: string;
  logoUrl?: string | null;
  color?: string | null;
}

function WorkspaceMark({ name, logoUrl, color }: WorkspaceMarkProps) {
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary text-xs font-bold text-white"
      style={color ? { backgroundColor: color } : undefined}
    >
      {logoUrl
        ? <img src={logoUrl} alt="" className="h-full w-full object-cover" />
        : name.slice(0, 2).toUpperCase()
      }
    </span>
  );
}

const actionIcon = 'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground';
const menuItem = 'cursor-pointer gap-3 rounded-lg px-2 py-2';

interface WorkspaceSwitcherProps {
  /** 'sidebar' is for dark teal surfaces. */
  tone?: 'default' | 'sidebar';
}

export function WorkspaceSwitcher({ tone = 'default' }: WorkspaceSwitcherProps) {
  const { workspace, workspaces, role, switchWorkspace } = useWorkspace();
  const [createOpen, setCreateOpen] = useState(false);

  if (!workspace) return null;

  const plan = workspace.plan ?? 'free';
  const canAdmin = role === 'admin' || role === 'master_admin';
  const onDark = tone === 'sidebar';

  return (
    <>
      {/* Non-modal, so opening the create dialog from the menu does not fight over focus. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'group flex w-full items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors',
              onDark
                ? cn('bg-sidebar-accent py-2 text-sidebar-foreground hover:bg-sidebar-accent/80', focusOnDark)
                : cn('h-10 max-w-[260px] border border-border bg-background pl-1 text-foreground hover:bg-muted', focusOnLight)
            )}
            aria-label="Switch workspace"
          >
            <WorkspaceMark name={workspace.name} logoUrl={workspace.logo_url} color={workspace.brand_color} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{workspace.name}</span>
            {onDark && <PlanBadge plan={plan} className="flex-shrink-0" />}
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'h-4 w-4 flex-shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180',
                onDark ? 'text-sidebar-muted' : 'text-muted-foreground'
              )}
            />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="start" sideOffset={6} className="w-72 max-w-[calc(100vw-1.5rem)] rounded-xl p-1.5 shadow-float">
          {/* Workspace list */}
          {workspaces.length > 0 && (
            <>
              <DropdownMenuLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                Your Workspaces
              </DropdownMenuLabel>
              <div className="max-h-56 space-y-0.5 overflow-y-auto">
                {workspaces.map((ws) => {
                  const isActive = workspace.id === ws.id;
                  return (
                    <DropdownMenuItem
                      key={ws.id}
                      onSelect={() => { switchWorkspace(ws.id); }}
                      aria-current={isActive ? 'true' : undefined}
                      className={cn(menuItem, isActive && 'bg-accent text-accent-foreground')}
                    >
                      <WorkspaceMark name={ws.name} logoUrl={ws.logo_url} color={ws.brand_color} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{ws.name}</span>
                        <span className="block truncate text-xs capitalize text-muted-foreground">{ws.plan ?? 'free'} plan</span>
                      </span>
                      {isActive && <Check className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />}
                    </DropdownMenuItem>
                  );
                })}
              </div>
              <DropdownMenuSeparator className="my-1.5" />
            </>
          )}

          {/* Actions */}
          <DropdownMenuItem onSelect={() => setCreateOpen(true)} className={menuItem}>
            <span className={actionIcon}><Plus className="h-4 w-4" aria-hidden="true" /></span>
            <span className="text-sm font-medium">Create workspace</span>
          </DropdownMenuItem>

          {canAdmin && (
            <DropdownMenuItem asChild className={menuItem}>
              <Link href="/dashboard/workspace">
                <span className={actionIcon}><Settings className="h-4 w-4" aria-hidden="true" /></span>
                <span className="text-sm font-medium">Workspace settings</span>
              </Link>
            </DropdownMenuItem>
          )}

          {canAdmin && (
            <DropdownMenuItem asChild className={menuItem}>
              <Link href="/dashboard/team">
                <span className={actionIcon}><UserPlus className="h-4 w-4" aria-hidden="true" /></span>
                <span className="text-sm font-medium">Invite members</span>
              </Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateWorkspaceModal
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
    </>
  );
}
