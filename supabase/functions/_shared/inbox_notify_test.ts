import { assertEquals } from "jsr:@std/assert@1";
import type { InboxItem } from "./inbox_events.ts";
import { type Db, notifyInbox } from "./inbox_notify.ts";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const item = (o: Partial<InboxItem> = {}): InboxItem => ({
  op: "save", kind: "message", thread_id: "t", external_id: "e", direction: "inbound", created_at: new Date(NOW - 60_000).toISOString(), ...o,
});
const saved = { result: "saved", conversation_id: "conv-1" };

function mockDb(opts: { inbound?: number; workspace?: string | null; members?: string[]; allowed?: string[] } = {}) {
  const pushes: Record<string, unknown>[] = [];
  const tables: string[] = [];
  const chain = (table: string, result: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte"]) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve({ data: result, error: null });
    // deno-lint-ignore no-explicit-any
    q.then = (ok: any) => Promise.resolve(table === "inbox_messages" ? { count: opts.inbound ?? 1, error: null } : { data: result, error: null }).then(ok);
    return q;
  };
  const db: Db = {
    from: (table: string) => {
      tables.push(table);
      if (table === "social_accounts") return chain(table, { user_id: "owner", workspace_id: opts.workspace ?? null });
      if (table === "workspace_members") return chain(table, (opts.members ?? []).map((user_id) => ({ user_id })));
      return chain(table, null);
    },
    rpc: (fn, args) => {
      if (fn === "can_use_inbox") return Promise.resolve({ data: (opts.allowed ?? ["owner"]).includes(String(args!.p_user_id)), error: null });
      pushes.push(args!);
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { db, pushes, tables };
}

Deno.test("a new inbound message notifies the owner of a private account with event inbox_message", async () => {
  const { db, pushes } = mockDb();
  assertEquals(await notifyInbox(db, "acc", item(), saved, NOW), 1);
  assertEquals(pushes[0].p_event, "inbox_message");
  assertEquals(pushes[0].p_user_id, "owner");
  assertEquals(pushes[0].p_key, "conv-1");
});

Deno.test("shared account: only members who may use the account are told", async () => {
  const { db, pushes } = mockDb({ workspace: "ws", members: ["a", "b", "c"], allowed: ["a", "c"] });
  assertEquals(await notifyInbox(db, "acc", item({ kind: "comment" }), saved, NOW), 2);
  assertEquals(pushes.map((p) => p.p_user_id), ["a", "c"]);
  assertEquals(pushes[0].p_workspace_id, "ws");
});

Deno.test("a second inbound item in the same hour sends nothing", async () => {
  const { db, pushes } = mockDb({ inbound: 2 });
  assertEquals(await notifyInbox(db, "acc", item(), saved, NOW), 0);
  assertEquals(pushes.length, 0);
});

Deno.test("outbound, duplicate, edit and old items send nothing", async () => {
  const { db, pushes } = mockDb();
  assertEquals(await notifyInbox(db, "acc", item({ direction: "outbound" }), saved, NOW), 0);
  assertEquals(await notifyInbox(db, "acc", item(), { ...saved, result: "duplicate" }, NOW), 0);
  assertEquals(await notifyInbox(db, "acc", item({ op: "edit" }), saved, NOW), 0);
  assertEquals(await notifyInbox(db, "acc", item({ created_at: new Date(NOW - 2 * 3600_000).toISOString() }), saved, NOW), 0);
  assertEquals(pushes.length, 0);
});

Deno.test("a failing database does not throw", async () => {
  const db: Db = { from: () => { throw new Error("down"); }, rpc: () => Promise.reject(new Error("down")) };
  assertEquals(await notifyInbox(db, "acc", item(), saved, NOW), 0);
});
