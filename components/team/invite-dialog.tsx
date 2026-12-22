'use client';

import { useEffect, useState } from 'react';
import { Copy, Mail } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { roleLabel } from '@/lib/permissions';
import type { InviteOptions, WorkspaceRole } from '@/lib/workspace-context';
import { RolePicker, roleNeedsAccounts } from './role-picker';
import { AccountPicker } from './account-picker';

const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  emailConnected: boolean;
  invite: (email: string, role: WorkspaceRole, options?: InviteOptions) => Promise<{ link: string | null; error: string | null; emailError: string | null }>;
  /** 'team' offers admin, manager and content scheduler; 'client' invites a client. */
  kind?: 'team' | 'client';
}

const TEAM_ROLES: WorkspaceRole[] = ['admin', 'manager', 'content_creator'];

export function InviteDialog({ open, onOpenChange, workspaceId, emailConnected, invite, kind = 'team' }: Props) {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('content_creator');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  // The kind decides the starting role each time the dialog opens.
  useEffect(() => {
    if (open) { setRole(kind === 'client' ? 'client' : 'content_creator'); setPermissions([]); }
  }, [open, kind]);

  const needsAccounts = roleNeedsAccounts(role);
  const noAccounts = needsAccounts && accountIds.length === 0 && groupIds.length === 0;

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) { setLink(null); setEmail(''); setPermissions([]); setAccountIds([]); setGroupIds([]); setEmailError(null); }
  };

  const submit = async () => {
    if (!email.trim() || busy) return;
    setBusy(true);
    const result = await invite(email, role, {
      permissions: needsAccounts ? permissions : [],
      accountIds: needsAccounts ? accountIds : [],
      groupIds: needsAccounts ? groupIds : [],
    });
    setBusy(false);
    if (result.error) { toast({ title: 'Could not create the invitation', description: result.error, variant: 'destructive' }); return; }
    setEmailError(result.emailError);
    setLink(result.link);
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: 'Link copied', variant: 'success' });
    } catch {
      toast({ title: 'Could not copy', description: 'Select the link and copy it by hand.', variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{kind === 'client' ? 'Invite client' : 'Invite team member'}</DialogTitle>
          <DialogDescription className="sr-only">Choose a role, its options and the accounts for the new member.</DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="mt-2 space-y-4">
            <p className="break-words text-sm leading-relaxed text-muted-foreground">
              {emailError ? (
                <>Send this link to <strong className="text-foreground">{email.trim()}</strong> yourself. {emailError}</>
              ) : (
                <>We emailed this link to <strong className="text-foreground">{email.trim()}</strong>. You can also copy it here.</>
              )}
            </p>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invitation link" className="font-mono text-xs" />
              <Button onClick={copy}><Copy className="mr-2 h-4 w-4" /> Copy</Button>
            </div>
            <p className="rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground">
              This link is shown only once and works only for that email address. If you lose it, invite the person again to get a new link.
            </p>
            <Button variant="outline" className="w-full" onClick={() => close(false)}>Done</Button>
          </div>
        ) : (
          <div className="mt-2 space-y-5">
            <div>
              <label htmlFor="invite-email" className={LABEL}>Email address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input id="invite-email" type="email" placeholder={kind === 'client' ? 'client@company.com' : 'teammate@company.com'} value={email}
                  onChange={(e) => setEmail(e.target.value)} className="pl-9" />
              </div>
            </div>
            <div>
              <p className={LABEL}>{kind === 'client' ? 'What the client may do' : 'Role'}</p>
              <RolePicker name="invite-role" role={role} permissions={permissions}
                roles={kind === 'client' ? ['client'] : TEAM_ROLES}
                onChange={(r, p) => { setRole(r); setPermissions(p); }} />
            </div>
            {needsAccounts && (
              <div>
                <p className={LABEL}>Accounts and groups</p>
                <AccountPicker workspaceId={workspaceId} accountIds={accountIds} groupIds={groupIds}
                  onChange={(a, g) => { setAccountIds(a); setGroupIds(g); }} />
                {noAccounts && (
                  <p role="status" className="mt-2 text-xs text-warning">
                    No accounts selected. This {roleLabel(role).toLowerCase()} will see nothing until you assign accounts.
                  </p>
                )}
              </div>
            )}
            <p className="rounded-xl bg-accent p-4 text-sm leading-relaxed text-accent-foreground">
              {emailConnected ? 'We email the invitation, and you also get a link to share.' : 'You get a link to share. No email is sent yet.'}
            </p>
            <div className="flex gap-3 pt-1">
              <Button variant="outline" className="flex-1" onClick={() => close(false)}>Cancel</Button>
              <Button className="flex-1" pending={busy} onClick={submit} disabled={!email.trim() || busy}>Create invite link</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
