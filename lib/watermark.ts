import { supabase } from '@/lib/supabase';
import { isWatermarkPosition } from '@/lib/image-geometry';
import type { WatermarkSettings } from '@/lib/image-canvas';

export const DEFAULT_WATERMARK: WatermarkSettings = {
  mode: 'text', text_value: '', image_url: null, mark_position: 'bottom-right', size_pct: 20, opacity_pct: 70, apply_by_default: false,
};

/** Read the workspace watermark. Null when none is saved yet. Throws a plain message. */
export async function getWatermark(workspaceId: string): Promise<WatermarkSettings | null> {
  const { data, error } = await supabase.rpc('get_watermark_settings', { p_workspace_id: workspaceId });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  if (isWatermarkRemoved(row)) return null;
  return {
    mode: row.mode === 'image' ? 'image' : 'text',
    text_value: String(row.text_value ?? ''),
    image_url: row.image_url ?? null,
    mark_position: isWatermarkPosition(row.mark_position) ? row.mark_position : 'bottom-right',
    size_pct: Number(row.size_pct) || 20,
    opacity_pct: Number(row.opacity_pct) || 70,
    apply_by_default: !!row.apply_by_default,
  };
}

export async function saveWatermark(workspaceId: string, s: WatermarkSettings): Promise<void> {
  const { error } = await supabase.rpc('set_watermark_settings', {
    p_workspace_id: workspaceId, p_mode: s.mode, p_text: s.text_value, p_image_url: s.image_url,
    p_position: s.mark_position, p_size_pct: s.size_pct, p_opacity_pct: s.opacity_pct, p_apply_by_default: s.apply_by_default,
  });
  if (error) throw new Error(/not allowed/i.test(error.message) ? 'Only the owner or an admin can change the watermark.' : error.message);
}

/** A saved row with text mode, no text and no default means the watermark was removed. */
function isWatermarkRemoved(row: { mode?: string; text_value?: string | null; image_url?: string | null; apply_by_default?: boolean }): boolean {
  return row.mode !== 'image' && !String(row.text_value ?? '').trim() && !row.apply_by_default;
}

/** Clears the workspace watermark (empty text, not on by default). */
export async function removeWatermark(workspaceId: string): Promise<void> {
  await saveWatermark(workspaceId, { ...DEFAULT_WATERMARK, mode: 'text', text_value: '', image_url: null, apply_by_default: false });
}
