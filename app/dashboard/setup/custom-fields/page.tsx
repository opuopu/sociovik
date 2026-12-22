'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { listAllWorkspaceAccounts, type WorkspaceAccount } from '@/lib/team-access';
import { deleteField, listFields, listFieldValues, saveField, type CustomField, type FieldValue } from '@/lib/setup-data';
import { canManageSetup, FIELD_VALUE_MAX, fieldKeyProblem, placeholder } from '@/lib/setup-rules';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton } from '@/components/ux/skeleton';
import { PlatformIcon } from '@/components/marketing/platforms';
import { ConfirmDelete, SearchBox } from '@/components/publish/setup-parts';
import { Braces, Pencil, Plus, Search, Trash2 } from 'lucide-react';

const accountName = (a: WorkspaceAccount) => a.name || a.username || 'Account';

function FieldDialog({ workspaceId, field, accounts, values, onClose }: {
  workspaceId: string; field: CustomField | null; accounts: WorkspaceAccount[]; values: FieldValue[]; onClose: (saved: boolean) => void;
}) {
  const before = useMemo(() => Object.fromEntries(values.filter((v) => v.field_id === field?.id).map((v) => [v.account_id, v.value])), [values, field]);
  const [key, setKey] = useState(field?.key ?? '');
  const [typed, setTyped] = useState<Record<string, string>>(before);
  const [find, setFind] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const shown = accounts.filter((a) => !find.trim() || accountName(a).toLowerCase().includes(find.trim().toLowerCase()));
  const [keyError, setKeyError] = useState('');
  const keyRef = useRef<HTMLInputElement>(null);

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const problem = !key ? 'Key is required' : fieldKeyProblem(key) ? 'Key can use lower-case letters, numbers and _ only' : '';
    if (problem) { setKeyError(problem); keyRef.current?.focus(); return; }
    setSaving(true);
    const err = await saveField(workspaceId, field?.id ?? null, key, typed, before);
    setSaving(false);
    if (err) setError(err); else onClose(true);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(false); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{field ? 'Edit custom field' : 'New custom field'}</DialogTitle>
          <DialogDescription>Write {placeholder(key || 'key')} in a post. Each account posts its own value.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="space-y-4">
          <div>
            <label htmlFor="cf-key" className="mb-1.5 block text-sm font-semibold text-foreground">Key</label>
            <Input id="cf-key" ref={keyRef} value={key} maxLength={40} className="h-10" placeholder="phone"
              onChange={(e) => { setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]+/g, '_')); setError(''); setKeyError(''); }}
              aria-invalid={!!keyError} aria-describedby={keyError ? 'cf-key-err cf-key-help' : 'cf-key-help'} />
            <p id="cf-key-help" className="mt-1 text-xs text-muted-foreground">Lower-case letters, numbers and _. It starts with a letter.</p>
            {keyError && <p id="cf-key-err" role="alert" className="mt-1 text-xs text-destructive">{keyError}</p>}
          </div>
          <div>
            <p className="mb-1.5 text-sm font-semibold text-foreground">Value for each account</p>
            {accounts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shared accounts yet. Share an account with the team first.</p>
            ) : (
              <>
                {accounts.length > 6 && <div className="mb-2"><SearchBox value={find} onChange={setFind} label="Search accounts" /></div>}
                <ul className="max-h-[40dvh] space-y-2 overflow-y-auto pr-1">
                  {shown.map((a) => (
                    <li key={a.id} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                      <label htmlFor={`cf-${a.id}`} className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                        <PlatformIcon platform={a.platform} className="h-4 w-4 shrink-0" />
                        <span className="truncate">{accountName(a)}</span>
                      </label>
                      <Input id={`cf-${a.id}`} value={typed[a.id] ?? ''} maxLength={FIELD_VALUE_MAX} className="h-10" placeholder="Empty"
                        onChange={(e) => setTyped((t) => ({ ...t, [a.id]: e.target.value }))} />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">An empty value posts nothing in its place.</p>
              </>
            )}
          </div>
          {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1" onClick={() => onClose(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" className="h-10 flex-1" pending={saving} disabled={saving}>{field ? 'Save' : 'Create'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function CustomFieldsPage() {
  const { workspace, role, isOwner } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const canManage = canManageSetup(role, isOwner);
  const [fields, setFields] = useState<CustomField[]>([]);
  const [values, setValues] = useState<FieldValue[]>([]);
  const [accounts, setAccounts] = useState<WorkspaceAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CustomField | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CustomField | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    const [f, v, a] = await Promise.all([listFields(workspaceId), listFieldValues(workspaceId), listAllWorkspaceAccounts(workspaceId)]);
    const err = f.error ?? v.error ?? a.error;
    setError(err);
    if (!err) {
      setFields(f.data ?? []);
      setValues(v.data ?? []);
      // Only accounts of the workspace can have a value.
      setAccounts(a.accounts.filter((x) => x.is_shared && x.can_post));
    }
    setLoading(false);
  }, [workspaceId]);
  useEffect(() => { load(); }, [load]);

  const shown = fields.filter((f) => !search.trim() || f.key.includes(search.trim().toLowerCase()));
  const filled = (id: string) => values.filter((v) => v.field_id === id && v.value.trim()).length;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Custom fields"
        description="Placeholders with a different value for each account, such as {{phone}}. Use them in posts."
        actions={canManage ? <Button onClick={() => setEditing('new')}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />New field</Button> : undefined}
      />
      <div className="space-y-4">
        <SearchBox value={search} onChange={setSearch} label="Search fields" />
        {loading ? (
          <div className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
        ) : error ? (
          <ErrorState title="Could not load the fields" message={error} onRetry={load} />
        ) : fields.length === 0 ? (
          <EmptyState icon={Braces} title="No custom fields yet"
            description={canManage ? 'Add a field, then give each account its value.' : 'An admin or manager can add fields.'}
            actionLabel={canManage ? 'New field' : undefined} onAction={canManage ? () => setEditing('new') : undefined} />
        ) : shown.length === 0 ? (
          <EmptyState icon={Search} title="No field matches" description="Try another word." />
        ) : (
          <ul className="space-y-2">
            {shown.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 sm:px-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-sm font-semibold text-foreground">{placeholder(f.key)}</p>
                  <p className="text-xs text-muted-foreground">Value set for {filled(f.id)} of {accounts.length} account{accounts.length !== 1 ? 's' : ''}</p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" className="h-10" onClick={() => setEditing(f)}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Edit</Button>
                    <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Delete ${f.key}`} onClick={() => setDeleting(f)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && workspaceId && (
        <FieldDialog workspaceId={workspaceId} field={editing === 'new' ? null : editing} accounts={accounts} values={values}
          onClose={(saved) => { setEditing(null); if (saved) { toast({ title: 'Field saved', variant: 'success' }); load(); } }} />
      )}
      {deleting && (
        <ConfirmDelete title={`Delete ${placeholder(deleting.key)}?`}
          description="Its values are deleted too. Posts that still use it will publish with nothing in its place."
          run={() => deleteField(deleting.id)}
          onClose={(done) => { setDeleting(null); if (done) { toast({ title: 'Field deleted' }); load(); } }} />
      )}
    </PageContainer>
  );
}
