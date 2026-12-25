'use client';

import { Copy, FolderInput, Image as ImageIcon, Film, FileText, Music, File, Pencil, Send, Tag, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { ContentAction, ContentCard } from '@/components/content/content-card';
import { TYPE_LABELS, isComposeMedia, type LibraryItem } from '@/lib/library';

const ICONS = { caption: FileText, image: ImageIcon, video: Film, document: FileText, audio: Music, other: File };

export interface ItemHandlers {
  canEdit: boolean;
  selected: boolean;
  folderName: string | null;
  onSelect: (checked: boolean) => void;
  onUse: (item: LibraryItem) => void;
  onCopy: (item: LibraryItem) => void;
  onTags: (item: LibraryItem) => void;
  onMove: (item: LibraryItem) => void;
  onEdit: (item: LibraryItem) => void;
  onDelete: (item: LibraryItem) => void;
}

function Thumb({ item, large }: { item: LibraryItem; large: boolean }) {
  const Icon = ICONS[item.item_type] ?? File;
  const size = large ? 'h-40 w-full' : 'h-10 w-10';
  if (item.item_type === 'image' && item.file_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.file_url} alt={item.name} loading="lazy" className={`${size} rounded-lg object-cover`} />;
  }
  return (
    <div className={`${size} flex shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground`} aria-hidden="true">
      <Icon className={large ? 'h-8 w-8' : 'h-5 w-5'} />
    </div>
  );
}

function Actions({ item, h }: { item: LibraryItem; h: ItemHandlers }) {
  const disabledUse = item.source === 'media' && !isComposeMedia(item.file_url);
  return (
    <>
      <ContentAction label={disabledUse ? 'Use in post (only files uploaded here can be used)' : 'Use in post'} icon={<Send className="h-4 w-4" />} onClick={() => h.onUse(item)} disabled={disabledUse} />
      {h.canEdit && <ContentAction label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => h.onEdit(item)} />}
      <ContentAction label={item.source === 'caption' ? 'Copy text' : 'Copy link'} icon={<Copy className="h-4 w-4" />} onClick={() => h.onCopy(item)} />
      {h.canEdit && <ContentAction label="Edit tags" icon={<Tag className="h-4 w-4" />} onClick={() => h.onTags(item)} />}
      {h.canEdit && <ContentAction label="Move to folder" icon={<FolderInput className="h-4 w-4" />} onClick={() => h.onMove(item)} />}
      {h.canEdit && <ContentAction label="Delete" tone="destructive" icon={<Trash2 className="h-4 w-4" />} onClick={() => h.onDelete(item)} />}
    </>
  );
}

const date = (s: string) => new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });

export function ItemCard({ item, h }: { item: LibraryItem; h: ItemHandlers }) {
  return (
    <ContentCard
      highlighted={h.selected}
      leading={h.canEdit ? <Checkbox checked={h.selected} onCheckedChange={(v) => h.onSelect(v === true)} aria-label={`Select ${item.name}`} /> : undefined}
      badges={<>
        <Badge variant="info">{TYPE_LABELS[item.item_type]}</Badge>
        {item.platform && item.platform !== 'general' && <Badge variant="neutral" className="capitalize">{item.platform}</Badge>}
        {h.folderName && <Badge variant="neutral">{h.folderName}</Badge>}
      </>}
      title={item.name}
      meta={<><span>{date(item.created_at)}</span>{item.creator_name && <span>{item.creator_name}</span>}</>}
      actions={<Actions item={item} h={h} />}
    >
      {item.source === 'media' ? <Thumb item={item} large /> : <p className="line-clamp-4 text-sm leading-relaxed text-muted-foreground">{item.content}</p>}
      {item.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">{item.tags.map((t) => <Badge key={t} variant="neutral">{t}</Badge>)}</div>
      )}
    </ContentCard>
  );
}

export function ItemRow({ item, h }: { item: LibraryItem; h: ItemHandlers }) {
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-2 shadow-card sm:flex-nowrap ${h.selected ? 'border-primary/40' : 'border-border/70'}`}>
      {h.canEdit && <Checkbox checked={h.selected} onCheckedChange={(v) => h.onSelect(v === true)} aria-label={`Select ${item.name}`} />}
      <Thumb item={item} large={false} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{item.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {TYPE_LABELS[item.item_type]} · {date(item.created_at)}{item.creator_name ? ` · ${item.creator_name}` : ''}{h.folderName ? ` · ${h.folderName}` : ''}
        </p>
      </div>
      <div className="hidden max-w-[12rem] flex-wrap gap-1 xl:flex">{item.tags.slice(0, 3).map((t) => <Badge key={t} variant="neutral">{t}</Badge>)}</div>
      <div className="flex shrink-0 items-center"><Actions item={item} h={h} /></div>
    </div>
  );
}
