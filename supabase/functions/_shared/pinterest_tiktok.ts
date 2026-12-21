// Scopes and profile reads used when connecting Pinterest and TikTok, and the
// Pinterest board that new Pins go to.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { AccessError, canManageConnection } from "./account_access.ts";
import { getValidAccessToken, ReconnectRequiredError, type SocialAccountRow } from "./tokens.ts";

// user_accounts:read is needed for GET /v5/user_account.
export const PINTEREST_SCOPE = "user_accounts:read,boards:read,boards:write,pins:read,pins:write";
export const TIKTOK_SCOPE = "user.info.basic,video.publish";

const PINTEREST_API = "https://api.pinterest.com/v5";
// Only fields that user.info.basic covers. follower_count needs user.info.stats,
// and one field without its scope makes TikTok refuse the whole request.
const TIKTOK_PROFILE_URL = "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url";

export interface NetworkProfile {
  external_id: string;
  username?: string;
  display_name?: string;
  avatar_url?: string;
}

export interface PinterestBoard {
  id: string;
  name: string;
}

export async function fetchPinterestProfile(token: string): Promise<NetworkProfile> {
  const res = await fetch(`${PINTEREST_API}/user_account`, { headers: { Authorization: `Bearer ${token}` } });
  const d = await res.json();
  if (!res.ok || !d.username) return { external_id: "" };
  return {
    external_id: d.username,
    username: d.username,
    display_name: d.business_name || d.username,
    avatar_url: d.profile_image ?? "",
  };
}

export async function fetchTikTokProfile(token: string): Promise<NetworkProfile> {
  const res = await fetch(TIKTOK_PROFILE_URL, { headers: { Authorization: `Bearer ${token}` } });
  const u = (await res.json())?.data?.user ?? {};
  return { external_id: u.open_id ?? "", username: u.display_name, display_name: u.display_name, avatar_url: u.avatar_url ?? "" };
}

/** All boards of the account, up to 1,000. Throws when Pinterest refuses the request. */
export async function listPinterestBoards(token: string): Promise<PinterestBoard[]> {
  const boards: PinterestBoard[] = [];
  let bookmark = "";
  for (let page = 0; page < 4; page++) {
    const qs = new URLSearchParams({ page_size: "250", ...(bookmark ? { bookmark } : {}) });
    const res = await fetch(`${PINTEREST_API}/boards?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Pinterest boards request failed (HTTP ${res.status})`);
    const d = await res.json();
    for (const b of d.items ?? []) if (b?.id) boards.push({ id: String(b.id), name: String(b.name ?? "Untitled board") });
    bookmark = d.bookmark ?? "";
    if (!bookmark) break;
  }
  return boards;
}

/**
 * The board to store when an account is connected: the earlier choice if it still
 * exists, or the only board. Otherwise the user picks one on the Accounts page.
 */
export function boardOnConnect(boards: PinterestBoard[], previousId?: unknown): Record<string, string> {
  const board = boards.find((b) => b.id === previousId) ?? (boards.length === 1 ? boards[0] : undefined);
  return board ? { default_board_id: board.id, default_board_name: board.name } : {};
}

export interface BoardResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Lists the boards of a Pinterest account the caller may connect, or, with `boardId`, stores
 * that board as the target for new Pins. The board must be one Pinterest returns.
 */
export async function pinterestBoards(admin: SupabaseClient, userId: string, accountId: unknown, boardId?: unknown): Promise<BoardResult> {
  if (typeof accountId !== "string" || !accountId) return { status: 400, body: { error: "accountId is required" } };
  if (boardId !== undefined && (typeof boardId !== "string" || !boardId)) return { status: 400, body: { error: "Choose a board" } };

  const { data: account, error } = await admin.from("social_accounts").select("*")
    .eq("id", accountId).eq("platform", "pinterest").maybeSingle();
  const notFound = { status: 404, body: { error: "Pinterest account not found" } };
  if (error || !account) return notFound;
  try {
    if (!(await canManageConnection(admin, userId, accountId))) return notFound;
  } catch (err) {
    if (err instanceof AccessError) return { status: err.status, body: { error: err.message, code: err.code } };
    throw err;
  }

  let boards: PinterestBoard[];
  try {
    const { token } = await getValidAccessToken(admin, account as SocialAccountRow);
    boards = await listPinterestBoards(token);
  } catch (err) {
    if (err instanceof ReconnectRequiredError) return { status: 409, body: { error: "Reconnect this Pinterest account first" } };
    return { status: 502, body: { error: "Could not load the boards from Pinterest. Try again." } };
  }
  if (boardId === undefined) return { status: 200, body: { boards } };

  const board = boards.find((b) => b.id === boardId);
  if (!board) return { status: 400, body: { error: "This board is not in the connected Pinterest account" } };
  const { error: saveErr } = await admin.from("social_accounts").update({
    extra_data: { ...(account.extra_data ?? {}), default_board_id: board.id, default_board_name: board.name },
    updated_at: new Date().toISOString(),
  }).eq("id", accountId);
  if (saveErr) return { status: 500, body: { error: "Could not save the board" } };
  return { status: 200, body: { success: true, board } };
}
