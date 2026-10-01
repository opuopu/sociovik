'use client';

import { useState } from 'react';
import { useWorkspace, type CreateWorkspaceInput } from '@/lib/workspace-context';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Building2, Globe, Clock, MapPin, Palette, AlertCircle } from 'lucide-react';

const TIMEZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];

const INDUSTRIES = [
  'Technology', 'Marketing & Advertising', 'Healthcare', 'Finance', 'E-commerce',
  'Education', 'Real Estate', 'Hospitality', 'Media & Entertainment', 'Fashion',
  'Food & Beverage', 'Non-profit', 'Other',
];

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'Canada', 'Australia',
  'Germany', 'France', 'Singapore', 'UAE', 'Other',
];

const BRAND_COLORS = [
  '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6',
  '#06B6D4', '#EC4899', '#6366F1', '#14B8A6', '#F97316',
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (workspaceId: string) => void;
}

export function CreateWorkspaceModal({ open, onOpenChange, onCreated }: Props) {
  const { createWorkspace } = useWorkspace();
  const [step, setStep] = useState(1);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState<CreateWorkspaceInput & { name: string }>({
    name: '',
    logo_url: '',
    industry: '',
    timezone: 'Asia/Kolkata',
    country: 'India',
    description: '',
    brand_color: '#3B82F6',
  });

  const update = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const handleCreate = async () => {
    if (!form.name.trim()) return;
    setCreating(true);
    setError('');
    const { workspace, error: err } = await createWorkspace(form);
    setCreating(false);
    if (err || !workspace) {
      setError(err ?? 'Something went wrong. Please try again.');
      return;
    }
    setStep(1);
    setForm({ name: '', logo_url: '', industry: '', timezone: 'Asia/Kolkata', country: 'India', description: '', brand_color: '#3B82F6' });
    onOpenChange(false);
    onCreated?.(workspace.id);
  };

  const handleClose = () => {
    if (creating) return;
    setStep(1);
    setError('');
    onOpenChange(false);
  };

  const initials = form.name
    ? form.name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : 'WS';

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-gray-900">
            <Building2 className="w-5 h-5 text-blue-600" />
            Create Workspace
          </DialogTitle>
        </DialogHeader>

        {/* Step indicator */}
        <div className="flex items-center gap-2 mb-2">
          {[1, 2].map((s) => (
            <div key={s} className="flex items-center gap-2">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                step === s ? 'bg-blue-600 text-white' : step > s ? 'bg-green-500 text-white' : 'bg-gray-100 text-gray-400'
              }`}>
                {step > s ? '✓' : s}
              </div>
              <span className={`text-xs font-medium ${step === s ? 'text-gray-900' : 'text-gray-400'}`}>
                {s === 1 ? 'Basic Info' : 'Branding'}
              </span>
              {s < 2 && <div className="w-8 h-px bg-gray-200 mx-1" />}
            </div>
          ))}
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-100 rounded-lg text-xs text-red-700">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Workspace Name *</label>
              <Input
                value={form.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder="Acme Marketing Agency"
                className="h-10 border-gray-200"
                autoFocus
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Description</label>
              <Textarea
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
                placeholder="A short description of your workspace..."
                className="border-gray-200 resize-none text-sm"
                rows={2}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                  <Building2 className="w-3.5 h-3.5 inline mr-1" />Industry
                </label>
                <Select value={form.industry} onValueChange={(v) => update({ industry: v })}>
                  <SelectTrigger className="h-10 border-gray-200 text-sm">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    {INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                  <MapPin className="w-3.5 h-3.5 inline mr-1" />Country
                </label>
                <Select value={form.country} onValueChange={(v) => update({ country: v })}>
                  <SelectTrigger className="h-10 border-gray-200 text-sm">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                <Clock className="w-3.5 h-3.5 inline mr-1" />Timezone
              </label>
              <Select value={form.timezone} onValueChange={(v) => update({ timezone: v })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMEZONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={handleClose}>Cancel</Button>
              <Button
                className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={() => setStep(2)}
                disabled={!form.name.trim()}
              >
                Next: Branding
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            {/* Preview */}
            <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-bold text-lg flex-shrink-0"
                style={{ backgroundColor: form.brand_color || '#3B82F6' }}
              >
                {form.logo_url ? (
                  <img src={form.logo_url} alt="" className="w-full h-full object-cover rounded-xl" />
                ) : initials}
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900">{form.name || 'Your Workspace'}</p>
                <p className="text-xs text-gray-400">{form.industry || 'No industry selected'}</p>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                <Globe className="w-3.5 h-3.5 inline mr-1" />Logo URL (optional)
              </label>
              <Input
                value={form.logo_url}
                onChange={(e) => update({ logo_url: e.target.value })}
                placeholder="https://yourcompany.com/logo.png"
                className="h-10 border-gray-200 text-sm"
              />
              <p className="text-xs text-gray-400 mt-1">Paste a URL to your company logo image.</p>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-700 mb-2 block">
                <Palette className="w-3.5 h-3.5 inline mr-1" />Brand Color
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {BRAND_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => update({ brand_color: c })}
                    className={`w-7 h-7 rounded-lg transition-transform hover:scale-110 ${form.brand_color === c ? 'ring-2 ring-offset-2 ring-gray-400 scale-110' : ''}`}
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
                <div className="flex items-center gap-1.5 ml-1">
                  <input
                    type="color"
                    value={form.brand_color || '#3B82F6'}
                    onChange={(e) => update({ brand_color: e.target.value })}
                    className="w-7 h-7 rounded-lg border border-gray-200 cursor-pointer"
                    title="Custom color"
                  />
                  <span className="text-xs text-gray-400">Custom</span>
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setStep(1)} disabled={creating}>
                Back
              </Button>
              <Button
                className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={handleCreate}
                disabled={creating || !form.name.trim()}
              >
                {creating
                  ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : 'Create Workspace'
                }
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
