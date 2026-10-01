'use client';

import { useRef, useState, useEffect } from 'react';
import Link from 'next/link';
import { useWorkspace } from '@/lib/workspace-context';
import { PLAN_CONFIG } from '@/lib/supabase';
import { CreateWorkspaceModal } from './workspace-create-modal';
import {
  ChevronDown, Check, Plus, Settings, UserPlus, Building2,
} from 'lucide-react';

const PLAN_BADGE: Record<string, { label: string; cls: string }> = {
  free:      { label: 'Free',      cls: 'bg-gray-100 text-gray-500' },
  essential: { label: 'Essential', cls: 'bg-blue-50 text-blue-700' },
  premium:   { label: 'Premium',   cls: 'bg-blue-600 text-white' },
  ultimate:  { label: 'Ultimate',  cls: 'bg-gray-900 text-white' },
};

export function WorkspaceSwitcher() {
  const { workspace, workspaces, role, switchWorkspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (!workspace) return null;

  const plan = workspace.plan ?? 'free';
  const planBadge = PLAN_BADGE[plan] ?? PLAN_BADGE.free;
  const initials = workspace.name.slice(0, 2).toUpperCase();
  const canAdmin = role === 'admin' || role === 'master_admin';

  return (
    <>
      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2.5 h-9 pl-2.5 pr-3 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 hover:border-gray-300 transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 max-w-[220px]"
          aria-expanded={open}
          aria-label="Switch workspace"
        >
          {/* Workspace avatar */}
          <div
            className="w-5 h-5 rounded flex items-center justify-center flex-shrink-0 text-white text-[9px] font-bold overflow-hidden"
            style={{ backgroundColor: workspace.brand_color ?? '#3B82F6' }}
          >
            {workspace.logo_url
              ? <img src={workspace.logo_url} alt="" className="w-full h-full object-cover" />
              : initials
            }
          </div>

          {/* Name + plan */}
          <div className="flex flex-col items-start min-w-0 flex-1">
            <span className="text-xs font-semibold text-gray-800 truncate leading-tight max-w-[120px]">
              {workspace.name}
            </span>
            <span className={`text-[9px] font-semibold px-1.5 py-0 rounded-full leading-tight ${planBadge.cls}`}>
              {planBadge.label}
            </span>
          </div>
          <ChevronDown className={`w-3.5 h-3.5 text-gray-400 flex-shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div className="absolute top-full left-0 mt-1.5 w-64 bg-white border border-gray-100 rounded-xl shadow-xl z-50 py-1.5 animate-in fade-in slide-in-from-top-1 duration-150">

            {/* Workspace list */}
            {workspaces.length > 0 && (
              <>
                <p className="px-3 pt-1 pb-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                  Your Workspaces
                </p>
                <div className="max-h-48 overflow-y-auto">
                  {workspaces.map((ws) => {
                    const wsInitials = ws.name.slice(0, 2).toUpperCase();
                    const isActive = workspace.id === ws.id;
                    return (
                      <button
                        key={ws.id}
                        onClick={() => { switchWorkspace(ws.id); setOpen(false); }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 hover:bg-gray-50 transition-colors text-left ${isActive ? 'bg-blue-50' : ''}`}
                      >
                        <div
                          className="w-7 h-7 rounded-md flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0 overflow-hidden"
                          style={{ backgroundColor: ws.brand_color ?? '#3B82F6' }}
                        >
                          {ws.logo_url
                            ? <img src={ws.logo_url} alt="" className="w-full h-full object-cover" />
                            : wsInitials
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-xs font-semibold truncate ${isActive ? 'text-blue-700' : 'text-gray-800'}`}>
                            {ws.name}
                          </p>
                          <p className="text-[10px] text-gray-400 truncate capitalize">{ws.plan ?? 'free'} plan</p>
                        </div>
                        {isActive && <Check className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <div className="mx-3 my-1 border-t border-gray-100" />
              </>
            )}

            {/* Actions */}
            <div className="px-1">
              <button
                onClick={() => { setCreateOpen(true); setOpen(false); }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-gray-50 transition-colors text-left"
              >
                <div className="w-7 h-7 rounded-md border-2 border-dashed border-gray-300 flex items-center justify-center flex-shrink-0">
                  <Plus className="w-3.5 h-3.5 text-gray-400" />
                </div>
                <span className="text-xs font-medium text-gray-600">Create Workspace</span>
              </button>

              {canAdmin && (
                <Link
                  href="/dashboard/workspace"
                  onClick={() => setOpen(false)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <div className="w-7 h-7 rounded-md bg-gray-100 flex items-center justify-center flex-shrink-0">
                    <Settings className="w-3.5 h-3.5 text-gray-500" />
                  </div>
                  <span className="text-xs font-medium text-gray-600">Workspace Settings</span>
                </Link>
              )}

              {canAdmin && (
                <Link
                  href="/dashboard/team"
                  onClick={() => setOpen(false)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <div className="w-7 h-7 rounded-md bg-gray-100 flex items-center justify-center flex-shrink-0">
                    <UserPlus className="w-3.5 h-3.5 text-gray-500" />
                  </div>
                  <span className="text-xs font-medium text-gray-600">Invite Members</span>
                </Link>
              )}
            </div>
          </div>
        )}
      </div>

      <CreateWorkspaceModal
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
    </>
  );
}
