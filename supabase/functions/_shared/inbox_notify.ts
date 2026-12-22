// Tells the people who may use an inbox account that something new came in (ADR-027, event `inbox_message`).
// push_notification applies each person's settings. At most one call per conversation per hour.
import type { InboxItem } from "./inbox_events.ts";

export const NOTIFY_WINDOW_MS = 3600_000;

// The part of the Supabase client that is used; tests pass a stand-in.
// deno-lint-ignore no-explicit-any
export type Db = { from: (table: string) => any; rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }> };

const TITLES: Record<string, [string, string]> = {
  message: ["New message", "%s new messages"],
  comment: ["New comment", "%s new comments"],
  mention: ["New mention", "%s new mentions"],
};

/** Returns how many people were passed to push_notification. Never throws: a failed notice must not fail the inbox. */
export async function notifyInbox(
  db: Db,
  accountId: string,
  item: InboxItem,
  // deno-lint-ignore no-explicit-any
  saved: any,
  now: number = Date.now(),
): Promise<number> {
  try {
    if (item.op !== "save" || item.direction !== "inbound" || saved?.result !== "saved" || !saved.conversation_id) return 0;
    // Old items read by the sync are not news.
    const at = item.created_at ? Date.parse(item.created_at) : now;
    if (!(now - at < NOTIFY_WINDOW_MS)) return 0;

    // One notice per conversation per hour: only the first inbound item of the hour sends.
    const since = new Date(now - NOTIFY_WINDOW_MS).toISOString();
    const { count, error: countError } = await db.from("inbox_messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", saved.conversation_id).eq("direction", "inbound").gte("created_at", since);
    if (countError || (count ?? 0) > 1) return 0;

    const { data: account } = await db.from("social_accounts").select("user_id, workspace_id").eq("id", accountId).maybeSingle();
    if (!account) return 0;
    let people: string[] = [account.user_id];
    if (account.workspace_id) {
      const { data: members } = await db.from("workspace_members").select("user_id").eq("workspace_id", account.workspace_id);
      people = [...new Set<string>((members ?? []).map((m: { user_id: string }) => m.user_id))];
    }

    const [one, many] = TITLES[item.kind] ?? TITLES.message;
    let sent = 0;
    for (const userId of people) {
      const { data: allowed } = await db.rpc("can_use_inbox", { p_user_id: userId, p_account_id: accountId });
      if (allowed !== true) continue;
      const { error } = await db.rpc("push_notification", {
        p_user_id: userId, p_workspace_id: account.workspace_id ?? null, p_type: "general", p_event: "inbox_message",
        p_key: saved.conversation_id, p_items: [saved.conversation_id],
        p_title: one, p_message: "Open the inbox to read and reply.",
        p_titles: many, p_messages: "Open the inbox to read and reply.", p_url: "/dashboard/inbox",
      });
      if (!error) sent++;
    }
    return sent;
  } catch (e) {
    console.error("[social-inbox] notify:", e instanceof Error ? e.message : "unknown error");
    return 0;
  }
}
