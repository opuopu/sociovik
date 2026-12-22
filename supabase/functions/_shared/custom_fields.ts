// Custom field placeholders ({{phone}}) in post text. Pure rules plus one loader. ADR-016.

const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9_]{0,39})\s*\}\}/g;

export interface FilledText {
  text: string;
  /** Keys that are defined for the workspace but have no value for this account. They became "". */
  missing: string[];
}

/**
 * Replaces {{key}} with the value of this account. `values` holds the defined keys (lower case) and
 * their value or null. A key that is defined but has no value becomes "" and is reported.
 * A key nobody defined stays as written: it may be ordinary text.
 */
export function fillPlaceholders(text: string, values: Map<string, string | null>): FilledText {
  const missing: string[] = [];
  const out = text.replace(PLACEHOLDER, (whole, raw: string) => {
    const key = raw.toLowerCase();
    if (!values.has(key)) return whole;
    const v = values.get(key);
    if (v == null || v === "") {
      if (!missing.includes(key)) missing.push(key);
      return "";
    }
    return v;
  });
  return { text: out, missing };
}

export function hasPlaceholder(text: unknown): boolean {
  return typeof text === "string" && new RegExp(PLACEHOLDER.source).test(text);
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/**
 * Returns the post with its content and first comment filled in for the account it goes to.
 * When the fields cannot be read this throws, so the post is retried and never goes out with {{key}} showing.
 */
export async function withCustomFields<T extends Record<string, unknown>>(admin: Admin, post: T, accountId: string): Promise<T> {
  const content = String(post.content ?? "");
  const comment = typeof post.first_comment === "string" ? post.first_comment : "";
  if (!post.workspace_id || (!hasPlaceholder(content) && !hasPlaceholder(comment))) return post;
  const { data: fields, error } = await admin.from("custom_fields").select("id, key").eq("workspace_id", post.workspace_id);
  if (error) throw new Error(error.message);
  if (!fields?.length) return post;
  const { data: vals, error: vErr } = await admin.from("custom_field_values").select("field_id, value")
    .eq("account_id", accountId).eq("workspace_id", post.workspace_id);
  if (vErr) throw new Error(vErr.message);
  const byField = new Map<string, string>((vals ?? []).map((v: { field_id: string; value: string }) => [v.field_id, v.value]));
  const map = new Map<string, string | null>();
  for (const f of fields as { id: string; key: string }[]) map.set(String(f.key).toLowerCase(), byField.get(f.id) ?? null);
  const a = fillPlaceholders(content, map);
  const b = comment ? fillPlaceholders(comment, map) : { text: comment, missing: [] as string[] };
  const missing = [...new Set([...a.missing, ...b.missing])];
  if (missing.length) {
    console.warn(`[publisher] post ${String(post.id)}: no value for ${missing.map((k) => `{{${k}}}`).join(", ")} on account ${accountId}; sent empty`);
  }
  return { ...post, content: a.text, ...(comment ? { first_comment: b.text } : {}) };
}
