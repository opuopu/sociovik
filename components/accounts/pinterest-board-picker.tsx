'use client';

import { useState } from 'react';
import { listPinterestBoards, savePinterestBoard, type PinterestBoard } from '@/lib/social';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';

interface Props {
  accountId: string;
  boardId?: string;
  boardName?: string;
  onSaved: () => void;
}

/** Shows the board new Pins go to and lets the user change it. */
export function PinterestBoardPicker({ accountId, boardId, boardName, onSaved }: Props) {
  const { toast } = useToast();
  const [boards, setBoards] = useState<PinterestBoard[] | null>(null);
  const [busy, setBusy] = useState(false);
  const selectId = `pinterest-board-${accountId}`;

  const load = async () => {
    setBusy(true);
    const res = await listPinterestBoards(accountId);
    setBusy(false);
    if (res.error) {
      toast({ title: 'Could not load boards', description: res.error, variant: 'destructive' });
      return;
    }
    if (!res.boards?.length) {
      toast({ title: 'No boards found', description: 'Create a board on Pinterest first, then try again.' });
      return;
    }
    setBoards(res.boards);
  };

  const save = async (id: string) => {
    setBusy(true);
    const res = await savePinterestBoard(accountId, id);
    setBusy(false);
    if (res.error) {
      toast({ title: 'Could not save the board', description: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: 'Board saved', variant: 'success' });
    setBoards(null);
    onSaved();
  };

  if (boards) {
    return (
      <div className="mt-3">
        <Label htmlFor={selectId} className="mb-1.5 block text-sm font-medium">Board for new Pins</Label>
        <Select value={boards.some((b) => b.id === boardId) ? boardId : undefined} onValueChange={save} disabled={busy}>
          <SelectTrigger id={selectId}><SelectValue placeholder="Choose a board" /></SelectTrigger>
          <SelectContent>
            {boards.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <span className={boardId ? 'text-muted-foreground' : 'text-warning'}>
        {boardId ? `New Pins go to: ${boardName || 'chosen board'}` : 'Choose a board before you post'}
      </span>
      <Button variant="outline" size="sm" onClick={load} pending={busy}>{boardId ? 'Change board' : 'Choose board'}</Button>
    </div>
  );
}
