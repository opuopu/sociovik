'use client';

import { useState } from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { textOn } from '@/lib/setup-rules';
import { Search } from 'lucide-react';

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="relative sm:max-w-sm">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} className="h-10 pl-9" />
    </div>
  );
}

/** Asks first, then runs the delete. `run` returns an error text or null. */
export function ConfirmDelete({ title, description, onClose, run }: {
  title: string; description: string; onClose: (deleted: boolean) => void; run: () => Promise<string | null>;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !working) onClose(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>Keep</AlertDialogCancel>
          <AlertDialogAction disabled={working} className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={async (e) => {
              e.preventDefault();
              setWorking(true);
              const err = await run();
              setWorking(false);
              if (err) setError(err); else onClose(true);
            }}>
            {working ? 'Deleting' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function TagChip({ tag }: { tag: { name: string; colour: string } }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: tag.colour, color: textOn(tag.colour) }}>
      <span className="truncate">{tag.name}</span>
    </span>
  );
}
