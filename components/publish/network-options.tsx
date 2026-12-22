'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { PlatformIcon } from '@/components/marketing/platforms';
import {
  cleanUsername, DOC_TITLE_MAX, IG_MAX_TAGS, tagPosition,
  type IgTag, type NetworkOptions, type OptionProblem, type PlaceRef,
} from '@/lib/network-options';
import { searchPlaces, uploadPdf, type PlaceHit } from '@/lib/network-options-data';
import { FileText, MapPin, Search, Upload, UserPlus, X } from 'lucide-react';

interface Props {
  platforms: string[];
  /** First selected account of each network, used for the place search. */
  accountOf: Record<string, string | undefined>;
  mediaUrls: string[];
  isVideo: (url: string) => boolean;
  value: NetworkOptions;
  onChange: (next: NetworkOptions) => void;
  userId: string | null;
  problems: OptionProblem[];
}

const LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn' };

function Section({ platform, title, children }: { platform: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-label={`${LABEL[platform]}: ${title}`} className="space-y-3 rounded-lg bg-muted p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <PlatformIcon platform={platform} className="h-4 w-4" />{LABEL[platform]} · {title}
      </p>
      {children}
    </section>
  );
}

function PlacePicker({ id, accountId, value, onChange, hint }: {
  id: string; accountId: string | undefined; value: PlaceRef | null; onChange: (p: PlaceRef | null) => void; hint: string;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PlaceHit[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!accountId || q.trim().length < 2 || busy) return;
    setBusy(true);
    setError('');
    const r = await searchPlaces(accountId, q.trim());
    setBusy(false);
    setHits(r.places);
    setError(r.error ?? '');
  };
  if (value) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="info" className="gap-1.5"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{value.name}</Badge>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Remove place</Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">{hint}</label>
      <div className="flex items-center gap-2">
        <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a city, shop or venue"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } }} className="min-w-0 flex-1 bg-background" />
        <Button type="button" variant="outline" onClick={run} pending={busy} disabled={!accountId || q.trim().length < 2}>
          <Search className="mr-1.5 h-4 w-4" aria-hidden="true" />Search
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {hits && !error && (hits.length === 0
        ? <p role="status" className="text-sm text-muted-foreground">No places found. Try another name.</p>
        : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-background">
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => { onChange({ id: h.id, name: h.name }); setHits(null); setQ(''); }}
                  className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <span className="text-sm font-medium text-foreground">{h.name}</span>
                  {h.where && <span className="text-xs text-muted-foreground">{h.where}</span>}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function ImageTagger({ url, index, tags, onChange }: { url: string; index: number; tags: IgTag[]; onChange: (t: IgTag[]) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [spot, setSpot] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const add = () => {
    const username = cleanUsername(name);
    if (!username || tags.length >= IG_MAX_TAGS) return;
    onChange([...tags, { username, ...spot }]);
    setName('');
    setSpot({ x: 0.5, y: 0.5 });
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <img src={url} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
        <span className="min-w-0 flex-1 text-sm text-foreground">Image {index + 1}{tags.length > 0 && <span className="text-muted-foreground"> · {tags.length} tagged</span>}</span>
        <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          <UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />{open ? 'Done' : 'Tag people'}
        </Button>
      </div>
      {open && (
        <div className="space-y-3 rounded-lg bg-background p-3">
          <p className="text-xs text-muted-foreground">Click the image where the person is, then add their username. Without a click the tag goes in the middle.</p>
          <button type="button" aria-label={`Choose the tag spot on image ${index + 1}`}
            onClick={(e) => setSpot(tagPosition(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()))}
            className="relative block w-full max-w-sm overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <img src={url} alt="" className="block w-full" />
            {tags.map((t) => (
              <span key={t.username} style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-foreground/85 px-1.5 py-0.5 text-xs font-medium text-background">@{t.username}</span>
            ))}
            <span aria-hidden="true" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
              className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary" />
          </button>
          <div className="flex items-center gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} aria-label={`Instagram username to tag in image ${index + 1}`}
              placeholder="@username" maxLength={31} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} className="min-w-0 flex-1" />
            <Button type="button" variant="outline" onClick={add} disabled={!cleanUsername(name) || tags.length >= IG_MAX_TAGS}>Add</Button>
          </div>
          {tags.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <li key={t.username}>
                  <Badge variant="secondary" className="gap-1 pr-1">
                    @{t.username}
                    <button type="button" aria-label={`Remove @${t.username}`} onClick={() => onChange(tags.filter((x) => x !== t))}
                      className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Options that only one network takes: Instagram tags and location, Facebook place, LinkedIn document. */
export function NetworkOptionsPanel({ platforms, accountOf, mediaUrls, isVideo, value, onChange, userId, problems }: Props) {
  const pdfRef = useRef<HTMLInputElement>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfPercent, setPdfPercent] = useState(0);
  const [pdfError, setPdfError] = useState('');
  const on = (p: string) => platforms.includes(p);
  if (!on('instagram') && !on('facebook') && !on('linkedin')) return null;
  const images = mediaUrls.filter((u, i) => !isVideo(u) && mediaUrls.indexOf(u) === i);
  const set = (patch: Partial<NetworkOptions>) => onChange({ ...value, ...patch });

  const pickPdf = async (file: File | undefined) => {
    if (!file || pdfBusy) return;
    if (!userId) { setPdfError('Your account is still loading. Try again in a moment.'); return; }
    setPdfError('');
    setPdfPercent(0);
    setPdfBusy(true);
    const r = await uploadPdf(file, userId, (d) => setPdfPercent(Math.round(d * 100)));
    setPdfBusy(false);
    if (r.error || !r.doc) { setPdfError(r.error ?? 'The upload failed.'); return; }
    set({ liDoc: r.doc });
  };

  const notes = (p: string) => problems.filter((x) => x.platform === p).map((x, i) => (
    <p key={i} role={x.blocking ? 'alert' : undefined} className={`text-sm ${x.blocking ? 'text-destructive' : 'text-warning'}`}>{x.message}</p>
  ));

  return (
    <div className="space-y-3">
      {on('instagram') && (
        <Section platform="instagram" title="Tags and location">
          {images.length > 0
            ? images.map((url, i) => (
              <ImageTagger key={url} url={url} index={i} tags={value.igTags[url] ?? []}
                onChange={(t) => set({ igTags: { ...value.igTags, [url]: t } })} />
            ))
            : <p className="text-xs text-muted-foreground">Add an image to tag people in it.</p>}
          <PlacePicker id="compose-ig-location" accountId={accountOf.instagram} value={value.igLocation}
            onChange={(p) => set({ igLocation: p })} hint="Location shown on the post" />
          {notes('instagram')}
        </Section>
      )}
      {on('facebook') && (
        <Section platform="facebook" title="Place">
          {mediaUrls.some(isVideo)
            ? <p className="text-xs text-muted-foreground">Facebook does not take a place on video posts.</p>
            : <PlacePicker id="compose-fb-place" accountId={accountOf.facebook} value={value.fbPlace}
                onChange={(p) => set({ fbPlace: p })} hint="Check in to a place on this Page post" />}
          {notes('facebook')}
        </Section>
      )}
      {on('linkedin') && (
        <Section platform="linkedin" title="Document post">
          <p className="text-xs text-muted-foreground">Post a PDF that people can page through. Up to 100 MB and 300 pages.</p>
          <input ref={pdfRef} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Upload a PDF for LinkedIn"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; pickPdf(f); }} />
          {value.liDoc ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <a href={value.liDoc.url} target="_blank" rel="noreferrer" className="min-w-0 break-all text-sm font-medium text-primary underline">{value.liDoc.name}</a>
                {value.liDoc.sizeBytes && <span className="text-xs tabular-nums text-muted-foreground">{(value.liDoc.sizeBytes / 1024 / 1024).toFixed(1)} MB</span>}
                <Button type="button" variant="ghost" size="sm" onClick={() => set({ liDoc: null })}>Remove</Button>
              </div>
              <div>
                <label htmlFor="compose-li-doc-title" className="mb-1.5 block text-xs font-medium text-muted-foreground">Document title</label>
                <Input id="compose-li-doc-title" value={value.liDoc.title} maxLength={DOC_TITLE_MAX} className="bg-background"
                  onChange={(e) => set({ liDoc: { ...value.liDoc!, title: e.target.value } })} />
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" onClick={() => pdfRef.current?.click()} pending={pdfBusy}>
              <Upload className="mr-2 h-4 w-4" aria-hidden="true" />Upload PDF
            </Button>
          )}
          {pdfBusy && <Progress value={pdfPercent} className="h-2" aria-label="PDF upload" />}
          {pdfError && <p role="alert" className="text-sm text-destructive">{pdfError}</p>}
          {notes('linkedin')}
        </Section>
      )}
    </div>
  );
}
