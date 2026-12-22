'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { PERMISSION_LABELS, ROLE_OPTIONS, type MemberPermission } from '@/lib/team-access';
import type { WorkspaceRole } from '@/lib/workspace-context';

export const ROLE_CARDS: { role: WorkspaceRole; title: string; text: string }[] = [
  { role: 'admin', title: 'Admin', text: 'Can add users and has all permissions on all accounts. No billing.' },
  { role: 'manager', title: 'Manager', text: 'Posts without approval, approves posts and connects accounts. Works on assigned accounts.' },
  { role: 'content_creator', title: 'Content scheduler', text: 'Posts wait for approval. Works on assigned accounts.' },
  { role: 'client', title: 'Client', text: 'Sees posts. Everything else is switched on below. Works on assigned accounts.' },
];

/** Admins see every account, so only the other roles need accounts assigned. */
export const roleNeedsAccounts = (role: WorkspaceRole) => role !== 'admin' && role !== 'master_admin';

/** Keeps only the options that the role has. */
export function optionsFor(role: WorkspaceRole, permissions: string[]): MemberPermission[] {
  const allowed = ROLE_OPTIONS[role] ?? [];
  return allowed.filter((p) => permissions.includes(p));
}

interface Props {
  name: string;
  role: WorkspaceRole;
  permissions: string[];
  onChange: (role: WorkspaceRole, permissions: string[]) => void;
  disabled?: boolean;
  /** Only these roles are offered. Default: all. */
  roles?: WorkspaceRole[];
}

export function RolePicker({ name, role, permissions, onChange, disabled, roles }: Props) {
  return (
    <div role="radiogroup" aria-label="Role" className="space-y-2">
      {ROLE_CARDS.filter((card) => !roles || roles.includes(card.role)).map((card) => {
        const selected = card.role === role;
        const options = ROLE_OPTIONS[card.role] ?? [];
        return (
          <div
            key={card.role}
            className={`rounded-xl border p-3 transition-colors ${selected ? 'border-primary bg-accent/40' : 'border-border'}`}
          >
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="radio"
                name={name}
                value={card.role}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(card.role, optionsFor(card.role, permissions))}
                className="mt-1 h-4 w-4 accent-primary"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">{card.title}</span>
                <span className="block text-xs leading-relaxed text-muted-foreground">{card.text}</span>
              </span>
            </label>
            {selected && options.length > 0 && (
              <fieldset className="mt-3 space-y-2 border-t border-border/70 pt-3 pl-7" disabled={disabled}>
                <legend className="sr-only">Options for {card.title}</legend>
                {options.map((option) => {
                  const id = `${name}-${card.role}-${option}`;
                  return (
                    <div key={option} className="flex items-start gap-2">
                      <Checkbox
                        id={id}
                        checked={permissions.includes(option)}
                        onCheckedChange={(checked) =>
                          onChange(role, checked === true ? [...permissions, option] : permissions.filter((p) => p !== option))
                        }
                        className="mt-0.5"
                      />
                      <label htmlFor={id} className="cursor-pointer text-sm text-foreground">{PERMISSION_LABELS[option]}</label>
                    </div>
                  );
                })}
              </fieldset>
            )}
          </div>
        );
      })}
    </div>
  );
}
