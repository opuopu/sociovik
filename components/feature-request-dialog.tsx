'use client';

import { useState, type ReactNode } from 'react';
import { Lightbulb } from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { REQUEST_AREAS, requestErrors, submitFeatureRequest } from '@/lib/feature-requests';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface FeatureRequestButtonProps {
  /** Text of the button. Without it the button shows only the icon (for the top bar on phones). */
  children?: ReactNode;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
  /** Always shown, also on small screens. */
  label?: string;
}

/** A button that opens the "Request a feature" dialog. */
export function FeatureRequestButton({ children, variant = 'ghost', size = 'sm', className, label = 'Request a feature' }: FeatureRequestButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} aria-label={label} onClick={() => setOpen(true)}>
        {children ?? <Lightbulb className="h-4 w-4" aria-hidden="true" />}
      </Button>
      <FeatureRequestDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

export function FeatureRequestDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [area, setArea] = useState<string>('other');
  const [errors, setErrors] = useState<{ title?: string; details?: string }>({});
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const change = (next: boolean) => {
    if (sending) return;
    if (!next) { setErrors({}); setFailure(null); }
    onOpenChange(next);
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = requestErrors({ title, details });
    setErrors(found);
    if (found.title || found.details) return;
    setSending(true);
    setFailure(null);
    const error = await submitFeatureRequest({ title: title.trim(), details: details.trim(), area }, workspace?.id ?? null);
    setSending(false);
    if (error) { setFailure(error); return; }
    toast({ title: 'Thank you', description: 'Your idea was sent to our team.' });
    setTitle(''); setDetails(''); setArea('other');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-w-lg">
        <form onSubmit={send} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Request a feature</DialogTitle>
            <DialogDescription>Tell us what would make SocioVik better for you.</DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="fr-title">Title</Label>
            <Input
              id="fr-title" value={title} maxLength={120} autoComplete="off"
              onChange={(e) => setTitle(e.target.value)}
              aria-invalid={!!errors.title} aria-describedby={errors.title ? 'fr-title-error' : undefined}
              placeholder="For example: reorder posts in the queue"
            />
            {errors.title && <p id="fr-title-error" role="alert" className="text-xs text-destructive">{errors.title}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fr-area">Area</Label>
            <Select value={area} onValueChange={setArea}>
              <SelectTrigger id="fr-area"><SelectValue /></SelectTrigger>
              <SelectContent>
                {REQUEST_AREAS.map((a) => <SelectItem key={a.id} value={a.id}>{a.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fr-details">Details <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea
              id="fr-details" value={details} rows={4} maxLength={2000}
              onChange={(e) => setDetails(e.target.value)}
              aria-invalid={!!errors.details}
              placeholder="What are you trying to do, and what gets in the way?"
            />
            {errors.details && <p role="alert" className="text-xs text-destructive">{errors.details}</p>}
          </div>

          {failure && <p role="alert" className={cn('rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive')}>{failure}</p>}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => change(false)} disabled={sending}>Cancel</Button>
            <Button type="submit" pending={sending} disabled={sending}>Send request</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
