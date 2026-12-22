'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getMemberAccess, setMemberAccess, setMemberRole, type MemberPermission } from '@/lib/team-access';
import type { WorkspaceRole } from '@/lib/workspace-context';
import { RolePicker, optionsFor, roleNeedsAccounts } from './role-picker';
import { AccountPicker } from './account-picker';

export interface TeamMemberRef {
  user_id: string;
  role: WorkspaceRole;
  permissions?: string[];
  name: string;
  /** The role cannot change, for example the owner or your own row. */
  lockRole?: boolean;
}

interface Props {
  member: TeamMemberRef | null;
  workspaceId: string;
  onClose: () => void;
  onSaved: () => void;
}

const WARNING = 'No accounts assigned. This member will see nothing until you assign accounts.';

export function ChangeRoleDialog({ member, workspaceId, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [role, setRole] = useState<WorkspaceRole>('manager');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (member) { setRole(member.role); setPermissions(member.permissions ?? []); }
  }, [member]);

  const save = async () => {
    if (!member || busy) return;
    setBusy(true);
    const error = await setMemberRole(workspaceId, member.user_id, role, optionsFor(role, permissions) as MemberPermission[]);
    if (error) { setBusy(false); toast({ title: 'Could not change the role', description: error, variant: 'destructive' }); return; }
    let warn = false;
    if (roleNeedsAccounts(role)) {
      const { access } = await getMemberAccess(workspaceId, member.user_id);
      warn = !!access && access.account_ids.length === 0 && access.group_ids.length === 0;
    }
    setBusy(false);
    toast({ title: 'Role updated', description: warn ? WARNING : undefined, variant: warn ? 'destructive' : 'success' });
    onSaved();
    onClose();
  };

  return (
    <Dialog open={member !== null} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change role and options</DialogTitle>
          <DialogDescription className="break-words">{member?.name}</DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-4">
          <RolePicker name="member-role" role={role} permissions={permissions} disabled={busy}
            onChange={(r, p) => { setRole(r); setPermissions(p); }} />
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button className="flex-1" pending={busy} onClick={save} disabled={busy}>Save</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AssignAccountsDialog({ member, workspaceId, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!member) return;
    let current = true;
    setState('loading'); setMessage(null);
    getMemberAccess(workspaceId, member.user_id).then(({ access, error }) => {
      if (!current) return;
      if (error || !access) { setState('failed'); setMessage(error ?? 'Could not load the assigned accounts.'); return; }
      setAccountIds(access.account_ids ?? []); setGroupIds(access.group_ids ?? []); setState('ready');
    });
    return () => { current = false; };
  }, [member, workspaceId]);

  const save = async () => {
    if (!member || busy || state !== 'ready') return;
    setBusy(true);
    const error = await setMemberAccess(workspaceId, member.user_id, { account_ids: accountIds, group_ids: groupIds });
    setBusy(false);
    if (error) { toast({ title: 'Could not save the accounts', description: error, variant: 'destructive' }); return; }
    toast({ title: 'Accounts saved', variant: 'success' });
    onSaved();
    onClose();
  };

  return (
    <Dialog open={member !== null} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign accounts</DialogTitle>
          <DialogDescription className="break-words">{member?.name}</DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-4">
          {state === 'loading' && <p role="status" className="text-sm text-muted-foreground">Loading...</p>}
          {state === 'failed' && <p role="alert" className="text-sm text-destructive">{message}</p>}
          {state === 'ready' && member && (
            <>
              <AccountPicker workspaceId={workspaceId} accountIds={accountIds} groupIds={groupIds} disabled={busy}
                onChange={(a, g) => { setAccountIds(a); setGroupIds(g); }} />
              {accountIds.length === 0 && groupIds.length === 0 && (
                <p role="status" className="text-xs text-warning">{WARNING}</p>
              )}
            </>
          )}
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button className="flex-1" pending={busy} onClick={save} disabled={busy || state !== 'ready'}>Save</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One window for a user, like SocialPilot's edit user: role, its options and the accounts. A client stays a client. */
export function EditUserDialog({ member, workspaceId, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [role, setRole] = useState<WorkspaceRole>('manager');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!member) return;
    let current = true;
    setRole(member.role); setPermissions(member.permissions ?? []);
    setState('loading'); setMessage(null);
    getMemberAccess(workspaceId, member.user_id).then(({ access, error }) => {
      if (!current) return;
      if (error || !access) { setState('failed'); setMessage(error ?? 'Could not load the assigned accounts.'); return; }
      setAccountIds(access.account_ids ?? []); setGroupIds(access.group_ids ?? []); setState('ready');
    });
    return () => { current = false; };
  }, [member, workspaceId]);

  const isClient = member?.role === 'client';
  const locked = !!member?.lockRole;
  const needsAccounts = roleNeedsAccounts(role);

  const save = async () => {
    if (!member || busy || locked || state !== 'ready') return;
    setBusy(true);
    const roleError = await setMemberRole(workspaceId, member.user_id, role, optionsFor(role, permissions) as MemberPermission[]);
    if (roleError) { setBusy(false); toast({ title: 'Could not save the role', description: roleError, variant: 'destructive' }); return; }
    if (needsAccounts) {
      const accessError = await setMemberAccess(workspaceId, member.user_id, { account_ids: accountIds, group_ids: groupIds });
      if (accessError) {
        setBusy(false);
        toast({ title: 'Role saved, but the accounts were not', description: accessError, variant: 'destructive' });
        onSaved();
        return;
      }
    }
    setBusy(false);
    const warn = needsAccounts && accountIds.length === 0 && groupIds.length === 0;
    toast({ title: 'User saved', description: warn ? WARNING : undefined, variant: warn ? 'destructive' : 'success' });
    onSaved();
    onClose();
  };

  return (
    <Dialog open={member !== null} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isClient ? 'Edit client' : 'Edit user'}</DialogTitle>
          <DialogDescription className="break-words">{member?.name}</DialogDescription>
        </DialogHeader>
        <div className="mt-2 grid gap-5 md:grid-cols-2">
          <section aria-labelledby="edit-user-role">
            <h3 id="edit-user-role" className="mb-2 text-sm font-semibold text-foreground">{isClient ? 'What the client may do' : 'Role and permissions'}</h3>
            <RolePicker name="edit-user-role" role={role} permissions={permissions} disabled={busy || locked}
              roles={locked ? ['admin'] : isClient ? ['client'] : ['admin', 'manager', 'content_creator']}
              onChange={(r, p) => { setRole(r); setPermissions(p); }} />
            {locked && <p className="mt-2 text-xs text-muted-foreground">This role cannot be changed here. You cannot demote yourself or the owner.</p>}
          </section>
          <section aria-labelledby="edit-user-accounts">
            <h3 id="edit-user-accounts" className="mb-2 text-sm font-semibold text-foreground">Accounts</h3>
            {!needsAccounts ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">Admins can use every shared account.</p>
            ) : state === 'loading' ? (
              <p role="status" className="text-sm text-muted-foreground">Loading...</p>
            ) : state === 'failed' ? (
              <p role="alert" className="text-sm text-destructive">{message}</p>
            ) : (
              <>
                <AccountPicker workspaceId={workspaceId} accountIds={accountIds} groupIds={groupIds} disabled={busy}
                  onChange={(a, g) => { setAccountIds(a); setGroupIds(g); }} />
                {accountIds.length === 0 && groupIds.length === 0 && (
                  <p role="status" className="mt-2 text-xs text-warning">{WARNING}</p>
                )}
              </>
            )}
          </section>
        </div>
        <div className="mt-4 flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onClose} disabled={busy}>{locked ? 'Close' : 'Cancel'}</Button>
          {!locked && <Button className="flex-1" pending={busy} onClick={save} disabled={busy || state !== 'ready'}>Save</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
