// The tools of the SocioVik MCP server (ADR-032). Rights are decided by the database (mcp_call);
// the checks here only give quick, clear answers for input that can never work.

export type Scope = "read" | "write_drafts" | "schedule";

type JsonSchema = Record<string, unknown>;

export interface Tool {
  name: string;
  title: string;
  description: string;
  scope: Scope;
  inputSchema: JsonSchema;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
}

const platform: JsonSchema = {
  type: "string", pattern: "^[a-z_]{2,30}$", maxLength: 30,
  description: "Only this network, as list_accounts names it, like facebook, instagram, linkedin, twitter.",
};
const STATES = ["all", "draft", "waiting", "scheduled", "published", "failed", "rejected"];

const uuid = (description: string): JsonSchema => ({ type: "string", format: "uuid", description });
const time = (description: string): JsonSchema => ({ type: "string", format: "date-time", description });
const page = (max: number, fallback: number): Record<string, JsonSchema> => ({
  limit: { type: "integer", minimum: 1, maximum: max, default: fallback, description: `How many to return, at most ${max}.` },
  offset: { type: "integer", minimum: 0, maximum: 100000, default: 0, description: "How many to skip, for the next page." },
});
const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object", properties, required, additionalProperties: false,
});
const reading = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const writing = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const TOOLS: Tool[] = [
  {
    name: "list_workspaces",
    title: "List workspaces",
    description: "The SocioVik workspace this key belongs to, your role in it, its time zone and what the key may do.",
    scope: "read",
    inputSchema: object({}),
    annotations: reading,
  },
  {
    name: "list_accounts",
    title: "List social accounts",
    description: "Social accounts you may use in the workspace. Use an account's id to list, draft or schedule posts.",
    scope: "read",
    inputSchema: object({
      search: { type: "string", maxLength: 100, description: "Part of the account name or username." },
      platform,
      ...page(50, 25),
    }),
    annotations: reading,
  },
  {
    name: "list_posts",
    title: "List posts",
    description: "Posts you may see, newest first (scheduled: next first). Texts are cut to 300 characters.",
    scope: "read",
    inputSchema: object({
      state: { type: "string", enum: STATES, default: "all", description: "waiting = waiting for approval." },
      account_id: uuid("Only posts of this account."),
      platform,
      from: time("Only posts at or after this time (ISO 8601)."),
      to: time("Only posts before this time (ISO 8601)."),
      search: { type: "string", maxLength: 100, description: "Words in the text or title." },
      ...page(50, 20),
    }),
    annotations: reading,
  },
  {
    name: "get_analytics_summary",
    title: "Analytics summary",
    description: "Published, failed and scheduled posts in a period by network, and followers of the accounts you may use. Default: the last 30 days; at most one year.",
    scope: "read",
    inputSchema: object({ from: time("Start (ISO 8601)."), to: time("End (ISO 8601). Default: now.") }),
    annotations: reading,
  },
  {
    name: "list_queue_slots",
    title: "Next queue times",
    description: "The next free times in an account's posting queue. Use one as scheduled_at, or use_next_slot in schedule_post.",
    scope: "read",
    inputSchema: object({
      account_id: uuid("The account."),
      count: { type: "integer", minimum: 1, maximum: 10, default: 5, description: "How many times, at most 10." },
    }, ["account_id"]),
    annotations: reading,
  },
  {
    name: "create_draft",
    title: "Create a draft",
    description: "Saves a text post as a draft in SocioVik. Nothing is published. Add pictures or video in SocioVik.",
    scope: "write_drafts",
    inputSchema: object({
      account_id: uuid("The account the post is for."),
      content: { type: "string", minLength: 1, maxLength: 10000, description: "The text of the post." },
      title: { type: "string", maxLength: 200, description: "Title, for networks that use one." },
      link_url: { type: "string", format: "uri", maxLength: 2048, description: "A link to add to the post." },
      scheduled_at: time("The time you would like it to go out (ISO 8601). It stays a draft."),
    }, ["account_id", "content"]),
    annotations: writing,
  },
  {
    name: "schedule_post",
    title: "Schedule a post",
    description:
      "Schedules a text post for a time at least 5 minutes ahead. It never posts at once. If your posts need approval, it is sent for approval instead. Networks that need a picture or video (Instagram, Pinterest, TikTok, YouTube) take drafts only.",
    scope: "schedule",
    inputSchema: object({
      account_id: uuid("The account to post to."),
      content: { type: "string", minLength: 1, maxLength: 10000, description: "The text of the post." },
      scheduled_at: time("When to post (ISO 8601), at least 5 minutes from now."),
      use_next_slot: { type: "boolean", description: "Use the account's next free queue time instead of scheduled_at." },
      title: { type: "string", maxLength: 200, description: "Title, for networks that use one." },
      link_url: { type: "string", format: "uri", maxLength: 2048, description: "A link to add to the post." },
    }, ["account_id", "content"]),
    annotations: writing,
  },
];

export function toolsFor(scopes: string[]): Tool[] {
  return TOOLS.filter((t) => scopes.includes(t.scope));
}

export function findTool(name: unknown): Tool | undefined {
  return typeof name === "string" ? TOOLS.find((t) => t.name === name) : undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** Checks arguments against a tool's schema. Returns a short message, or null when they are fine. */
export function checkArgs(tool: Tool, args: unknown): string | null {
  if (args === undefined || args === null) args = {};
  if (typeof args !== "object" || Array.isArray(args)) return "Arguments must be an object";
  const schema = tool.inputSchema as { properties: Record<string, Record<string, unknown>>; required: string[] };
  const given = args as Record<string, unknown>;
  for (const key of schema.required) {
    if (given[key] === undefined || given[key] === null || given[key] === "") return `${key} is needed`;
  }
  for (const [key, value] of Object.entries(given)) {
    const rule = schema.properties[key];
    if (!rule) return `Unknown argument ${key}`;
    if (value === undefined || value === null) continue;
    const problem = checkValue(key, rule, value);
    if (problem) return problem;
  }
  return null;
}

function checkValue(key: string, rule: Record<string, unknown>, value: unknown): string | null {
  switch (rule.type) {
    case "string": {
      if (typeof value !== "string") return `${key} must be text`;
      if (typeof rule.minLength === "number" && value.trim().length < rule.minLength) return `${key} is needed`;
      if (typeof rule.maxLength === "number" && value.length > rule.maxLength) return `${key} is too long`;
      if (Array.isArray(rule.enum) && !rule.enum.includes(value)) return `${key} must be one of: ${rule.enum.join(", ")}`;
      if (typeof rule.pattern === "string" && !new RegExp(rule.pattern).test(value)) return `${key} is not valid`;
      if (rule.format === "uuid" && !UUID_RE.test(value)) return `${key} must be an id from SocioVik`;
      if (rule.format === "date-time" && (!TIME_RE.test(value) || Number.isNaN(Date.parse(value)))) {
        return `${key} must be a date and time, like 2027-01-31T09:00:00Z`;
      }
      if (rule.format === "uri" && !/^https?:\/\/\S+$/i.test(value)) return `${key} must be a full web address`;
      return null;
    }
    case "integer": {
      if (typeof value !== "number" || !Number.isInteger(value)) return `${key} must be a whole number`;
      if (typeof rule.minimum === "number" && value < rule.minimum) return `${key} must be at least ${rule.minimum}`;
      if (typeof rule.maximum === "number" && value > rule.maximum) return `${key} must be at most ${rule.maximum}`;
      return null;
    }
    case "boolean":
      return typeof value === "boolean" ? null : `${key} must be true or false`;
    default:
      return null;
  }
}
