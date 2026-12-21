// The email of a scheduled performance report. Names and post texts come from people and
// social networks, so all of them are escaped here.
import { type EmailContent, escapeHtml, layout, link, oneLine, unsubscribeFooter } from "../send-email/email.ts";

type Figure = number | null;
/** The sum of the known figures, and how many posts (followers: accounts) had one. */
type Total = [Figure, number];

/** What scheduled_report_figures returns. */
export interface PerformanceFigures {
  kind: "post" | "profile";
  columns: string[];
  timezone: string;
  start_day: string;
  end_day: string;
  accounts: number;
  posts: number;
  /** Posts that failed in the period, on the day they failed. */
  failed: number;
  totals: Record<string, Total>;
  rows: Record<string, string | Figure>[];
}

const LABELS: Record<string, string> = {
  followersStart: "Followers at start",
  followersEnd: "Followers at end",
  change: "Follower change",
  posts: "Posts",
  likes: "Likes",
  comments: "Comments",
  shares: "Shares",
  views: "Views",
  engagement: "Engagement",
  engagementPerPost: "Engagement per post",
};
const FOLLOWERS = ["followersStart", "followersEnd", "change"];
const POST_FIGURES = ["likes", "comments", "shares", "views", "engagement"];
const PROFILE_FIGURES = [...FOLLOWERS, "posts", ...POST_FIGURES, "engagementPerPost"];
// More columns do not fit in a mail on a phone. The totals and the report have all of them.
const TABLE_ORDER = ["engagement", "change", "followersEnd", "views", "posts", "likes", "comments", "shares", "engagementPerPost", "followersStart"];
const TABLE_COLUMNS = 3;
const PLATFORMS: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  twitter: "X",
  youtube: "YouTube",
  tiktok: "TikTok",
  pinterest: "Pinterest",
  threads: "Threads",
};
const COUNTS_NOTE = "Counts are the totals at the last sync, not only those gained in the period. A dash means the network gave no figure.";

const figure = (v: unknown): string => typeof v === "number" ? v.toLocaleString("en-IN") : "–";
const platform = (v: unknown): string => Object.hasOwn(PLATFORMS, String(v)) ? PLATFORMS[String(v)] : oneLine(v, 40);

function day(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function performanceReportUrl(appUrl: string, reportId: string, f: Pick<PerformanceFigures, "start_day" | "end_day">): string {
  return `${appUrl}/dashboard/reports?${new URLSearchParams({ schedule: reportId, from: f.start_day, to: f.end_day })}`;
}

export function performanceReportEmail(i: {
  reportName: string;
  workspaceName: string;
  figures: PerformanceFigures;
  reportUrl: string;
  unsubscribeUrl: string;
}): EmailContent {
  const f = i.figures;
  const isPost = f.kind === "post";
  const title = isPost ? "Post performance" : "Profile performance";
  const name = oneLine(i.reportName, 100) || title;
  const workspace = oneLine(i.workspaceName, 80);
  const period = `${day(f.start_day)} to ${day(f.end_day)} (${oneLine(f.timezone, 60)})`;

  // The chosen figures. A template with only text columns shows all of them.
  const possible = isPost ? POST_FIGURES : PROFILE_FIGURES;
  const chosen = possible.filter((c) => f.columns.includes(c));
  const figures = chosen.length > 0 ? chosen : possible;

  const totals: [string, string][] = [["Accounts", figure(f.accounts)], ["Posts published", figure(f.posts)]];
  if (f.failed > 0) totals.push(["Posts failed", figure(f.failed)]);
  for (const key of figures) {
    const total = f.totals[key];
    if (!total) continue; // posts and engagement per post have no total of their own
    const all = FOLLOWERS.includes(key) ? f.accounts : f.posts;
    const part = total[1] > 0 && total[1] < all ? ` (${figure(total[1])} of ${figure(all)} ${FOLLOWERS.includes(key) ? "accounts" : "posts"})` : "";
    totals.push([LABELS[key], figure(total[0]) + part]);
  }

  const tableFigures = TABLE_ORDER.filter((c) => figures.includes(c)).slice(0, TABLE_COLUMNS);
  const rows = f.rows.map((r) => {
    const account = `${oneLine(r.account, 60)}, ${platform(r.platform)}`;
    return {
      first: isPost ? oneLine(r.text, 80) || "(no text)" : account,
      second: isPost ? `${account}${typeof r.date === "string" ? `, ${day(r.date)}` : ""}` : "",
      cells: tableFigures.map((c) => figure(r[c])),
    };
  });
  const heading = isPost ? (f.posts > rows.length ? `Top ${rows.length} posts` : "Posts") : (f.accounts > rows.length ? `Top ${rows.length} accounts` : "Accounts");
  const none = "There were no posts in this period.";

  const td = "padding:6px 0;border-bottom:1px solid #f3f4f6;vertical-align:top";
  const right = `${td};text-align:right;padding-left:10px;white-space:nowrap`;
  const table = (body: string) => `<table style="width:100%;border-collapse:collapse;font-size:14px">${body}</table>`;
  const footer = unsubscribeFooter(workspace, i.unsubscribeUrl);
  const html = `<h1 style="font-size:20px;margin:0 0 4px">${escapeHtml(name)}</h1>` +
    `<p style="margin:0 0 16px;color:#6b7280">${title}, ${escapeHtml(workspace)}<br>${escapeHtml(period)}</p>` +
    table(totals.map(([a, b]) => `<tr><td style="${td}">${escapeHtml(a)}</td><td style="${right}">${escapeHtml(b)}</td></tr>`).join("")) +
    (rows.length === 0 ? `<p>${none}</p>` : `<h2 style="font-size:15px">${heading}</h2>` +
      table(
        `<tr><th style="${td};text-align:left">${isPost ? "Post" : "Account"}</th>${
          tableFigures.map((c) => `<th style="${right};white-space:normal">${LABELS[c]}</th>`).join("")
        }</tr>` +
          rows.map((r) =>
            `<tr><td style="${td};word-break:break-word">${escapeHtml(r.first)}${
              r.second ? `<br><span style="font-size:12px;color:#6b7280">${escapeHtml(r.second)}</span>` : ""
            }</td>${r.cells.map((c) => `<td style="${right}">${escapeHtml(c)}</td>`).join("")}</tr>`
          ).join(""),
      )) +
    `<p style="margin:20px 0">${link(i.reportUrl, "Open the report in SocioVik", true)}</p>` +
    `<p style="font-size:12px;color:#6b7280">${COUNTS_NOTE} The report opens for members who may see these accounts.</p>`;

  const text = `${name}\n${title}, ${workspace}\n${period}\n\n${totals.map(([a, b]) => `${a}: ${b}`).join("\n")}\n\n` +
    (rows.length === 0 ? none : `${heading}\n${
      rows.map((r) => `${r.first}${r.second ? ` (${r.second})` : ""}: ${tableFigures.map((c, n) => `${LABELS[c]} ${r.cells[n]}`).join(", ")}`).join("\n")
    }`) +
    `\n\nOpen the report: ${i.reportUrl}\n\n${COUNTS_NOTE}\n\n${footer.text}`;
  return { subject: oneLine(`${name}: ${workspace}`, 150), html: layout(html, footer.html), text };
}
