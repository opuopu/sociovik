// Who may connect, reconnect and publish with a social account, and which row a new
// connection is saved in (ADR-007). The rights themselves live in database functions;
// anything other than a clear yes from them is a no.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type AccessCode = "not_allowed" | "access_check_failed" | "platform_mismatch" | "different_account" | "already_in_team" | "save_failed";

const ACCESS_ERRORS: Record<AccessCode, { status: number; message: string }> = {
  not_allowed: { status: 403, message: "Not allowed" },
  access_check_failed: { status: 500, message: "Could not check your access. Try again." },
  platform_mismatch: { status: 400, message: "This account belongs to another network" },
  different_account: { status: 409, message: "Connect the same account again" },
  already_in_team: { status: 409, message: "This account is already in your team. Ask an admin to assign it to you." },
  save_failed: { status: 500, message: "Could not save the account" },
};

/** `code` goes into the redirect, `message` is safe to show. */
export class AccessError extends Error {
  code: AccessCode;
  status: number;
  constructor(code: AccessCode) {
    super(ACCESS_ERRORS[code].message);
    this.name = "AccessError";
    this.code = code;
    this.status = ACCESS_ERRORS[code].status;
  }
}

// ── Rights ───────────────────────────────────────────────────

async function askDatabase(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<boolean> {
  let answer: { data: unknown; error: unknown };
  try {
    answer = await admin.rpc(fn, args);
  } catch {
    throw new AccessError("access_check_failed");
  }
  if (answer.error) throw new AccessError("access_check_failed");
  return answer.data === true;
}

export function canConnectAccounts(admin: SupabaseClient, workspaceId: string, userId: string): Promise<boolean> {
  return askDatabase(admin, "can_connect_accounts", { p_workspace_id: workspaceId, p_user_id: userId });
}

/** May reconnect the account and choose its board. Not enough to disconnect it: see canManageAccount(). */
export function canManageConnection(admin: SupabaseClient, userId: string, accountId: string): Promise<boolean> {
  return askDatabase(admin, "can_use_account", { p_user_id: userId, p_account_id: accountId, p_action: "connect" });
}

/** May disconnect the account: the person who connected it, or an admin when it is shared. */
export function canManageAccount(admin: SupabaseClient, userId: string, accountId: string): Promise<boolean> {
  return askDatabase(admin, "can_use_account", { p_user_id: userId, p_account_id: accountId, p_action: "manage" });
}

export type PublishRefusal = { error: string; retryable: boolean };

/** Null = the post may be published now. No clear answer is a refusal that can be tried again. */
export async function publishRefusal(admin: SupabaseClient, postId: string): Promise<PublishRefusal | null> {
  const noAnswer = { error: "Could not check if this post may be published. Nothing was posted.", retryable: true };
  try {
    const { data, error } = await admin.rpc("post_publish_refusal", { p_post_id: postId });
    if (error) return noAnswer;
    if (data === null) return null;
    return typeof data === "string" && data ? { error: data, retryable: false } : noAnswer;
  } catch {
    return noAnswer;
  }
}

// ── Connecting ───────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An id from a request: null when left out. A malformed id is answered like a forbidden one. */
export function optionalId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new AccessError("not_allowed");
  return value;
}

export interface ConnectRequest {
  userId: string;
  platform: string;
  /** The workspace the connection is made in. */
  workspaceId: string | null;
  /** The account to reconnect. */
  accountId: string | null;
}

export interface StoredAccount {
  id: string;
  workspace_id: string | null;
  platform: string;
  external_id: string | null;
  // deno-lint-ignore no-explicit-any
  extra_data: Record<string, any> | null;
}

const STORED_COLUMNS = "id, workspace_id, platform, external_id, extra_data";

/** Throws unless the user may do this. Returns the account to reconnect, or null for a new connection. */
export async function authorizeConnect(admin: SupabaseClient, r: ConnectRequest): Promise<StoredAccount | null> {
  if (r.workspaceId && !(await canConnectAccounts(admin, r.workspaceId, r.userId))) throw new AccessError("not_allowed");
  if (!r.accountId) return null;

  const { data, error } = await admin.from("social_accounts").select(STORED_COLUMNS).eq("id", r.accountId).maybeSingle();
  if (error) throw new AccessError("access_check_failed");
  const account = data as StoredAccount | null;
  if (!account || !(await canManageConnection(admin, r.userId, account.id))) throw new AccessError("not_allowed");
  if (r.workspaceId && account.workspace_id && account.workspace_id !== r.workspaceId) throw new AccessError("not_allowed");
  if (account.platform !== r.platform) throw new AccessError("platform_mismatch");
  return account;
}

/** Rows of one network account, oldest first: those shared with the workspace, or the user's private ones. */
async function findRows(admin: SupabaseClient, r: ConnectRequest, externalId: string, workspaceId: string | null): Promise<StoredAccount[]> {
  const query = admin.from("social_accounts").select(STORED_COLUMNS).eq("platform", r.platform).eq("external_id", externalId);
  const scoped = workspaceId ? query.eq("workspace_id", workspaceId) : query.eq("user_id", r.userId).is("workspace_id", null);
  const { data, error } = await scoped.order("created_at").order("id");
  if (error) throw new AccessError("save_failed");
  return (data ?? []) as StoredAccount[];
}

/** A new connection may refresh a row the team already has only when the user may connect that very account. */
async function requireTeamRow(admin: SupabaseClient, r: ConnectRequest, accountId: string): Promise<void> {
  if (r.workspaceId && !(await canManageConnection(admin, r.userId, accountId))) throw new AccessError("already_in_team");
}

/**
 * Checks the rights again and picks the row to update, or null when a new one is needed.
 * Call it when the network has told us which account was connected.
 */
export async function findConnectTarget(admin: SupabaseClient, r: ConnectRequest, externalId: string): Promise<StoredAccount | null> {
  const reconnect = await authorizeConnect(admin, r);
  if (reconnect) {
    if (!externalId || reconnect.external_id !== externalId) throw new AccessError("different_account");
    return reconnect;
  }
  if (r.workspaceId) {
    const [shared] = await findRows(admin, r, externalId, r.workspaceId);
    if (shared) {
      await requireTeamRow(admin, r, shared.id);
      return shared;
    }
  }
  // A private row stays private: sharing it is a separate step.
  const [own] = await findRows(admin, r, externalId, null);
  if (own || r.workspaceId) return own ?? null;

  // No workspace named: the user's own account may have been shared since. Reconnect it there while they still may.
  const { data, error } = await admin.from("social_accounts").select(STORED_COLUMNS)
    .eq("user_id", r.userId).eq("platform", r.platform).eq("external_id", externalId).order("created_at").order("id");
  if (error) throw new AccessError("save_failed");
  for (const row of (data ?? []) as StoredAccount[]) {
    if (await canManageConnection(admin, r.userId, row.id)) return row;
  }
  return null;
}

export interface ConnectionData {
  external_id: string;
  [column: string]: unknown;
}

/**
 * Saves a connection in the row from findConnectTarget(). The first owner, the workspace and
 * the brand of an existing row are kept. `shared` tells if the workspace can use the account.
 */
export async function saveConnection(
  admin: SupabaseClient,
  r: ConnectRequest,
  target: StoredAccount | null,
  data: ConnectionData,
  brandId: string | null,
): Promise<{ id: string; shared: boolean }> {
  const { user_id: _u, workspace_id: _w, brand_id: _b, ...rest } = data;
  const values = { ...rest, last_connected_by: r.userId, last_connected_at: new Date().toISOString() };

  const update = async (id: string, extra: Record<string, unknown> = {}) => {
    // Also matches on the network account, so tokens never land on a row that changed meanwhile.
    const { data: row, error } = await admin.from("social_accounts").update({ ...values, ...extra })
      .eq("id", id).eq("platform", r.platform).eq("external_id", data.external_id).select("id").maybeSingle();
    if (error || !row) throw new AccessError("save_failed");
  };

  if (target) {
    // Connecting without a workspace sets the brand of a private account, as it always did.
    const plain = !r.workspaceId && !r.accountId && !target.workspace_id;
    await update(target.id, plain ? { brand_id: brandId } : {});
    return { id: target.id, shared: !!target.workspace_id };
  }

  const shared = !!r.workspaceId;
  const { data: created, error } = await admin.from("social_accounts")
    .insert({ ...values, platform: r.platform, user_id: r.userId, workspace_id: r.workspaceId, brand_id: brandId })
    .select("id").single();
  if (error?.code === "23505") {
    // Another request saved the same account first.
    const [row] = await findRows(admin, r, data.external_id, r.workspaceId);
    if (!row) throw new AccessError("save_failed");
    await requireTeamRow(admin, r, row.id);
    await update(row.id);
    return { id: row.id, shared };
  }
  if (error || !created) throw new AccessError("save_failed");
  return { id: await keepOneRow(admin, r, data.external_id, created.id, update), shared };
}

/** Two requests can insert the same account at the same moment. Every request then keeps the oldest row. */
async function keepOneRow(
  admin: SupabaseClient,
  r: ConnectRequest,
  externalId: string,
  createdId: string,
  update: (id: string) => Promise<void>,
): Promise<string> {
  let refused: AccessError | null = null;
  try {
    const rows = await findRows(admin, r, externalId, r.workspaceId);
    if (rows.length < 2 || !rows.some((row) => row.id === createdId)) return createdId;
    const keep = rows[0].id;
    if (keep !== createdId) {
      await requireTeamRow(admin, r, keep).catch((e) => void (refused = e));
      if (refused) {
        // Take our own row back: the team's row must stay as it is.
        await admin.from("social_accounts").delete().eq("id", createdId);
        throw refused;
      }
    }
    if (keep !== createdId) await update(keep);
    // Rows after ours in this list were inserted within the same moment.
    const extra = keep === createdId ? rows.slice(1).map((row) => row.id) : [createdId];
    const { error } = await admin.from("social_accounts").delete().in("id", extra);
    if (error) throw new AccessError("save_failed");
    return keep;
  } catch {
    if (refused) throw refused;
    // The connection itself is saved.
    console.error("[account_access] could not remove a double row of account", createdId);
    return createdId;
  }
}

// ── Disconnecting ────────────────────────────────────────────

export async function disconnectAccount(admin: SupabaseClient, userId: string, accountId: unknown): Promise<void> {
  const id = optionalId(accountId);
  if (!id || !(await canManageAccount(admin, userId, id))) throw new AccessError("not_allowed");
  const { data, error } = await admin.from("social_accounts").update({
    access_token: "",
    access_token_encrypted: "",
    refresh_token: "",
    refresh_token_encrypted: "",
    encryption_iv: "",
    extra_data_encrypted: "",
    connection_status: "error",
    is_active: false,
  }).eq("id", id).select("id").maybeSingle();
  if (error) throw new AccessError("save_failed");
  if (!data) throw new AccessError("not_allowed");
}
