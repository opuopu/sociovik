// Login permissions for the extra analytics figures (ADR-033).
// Each needs approval by the network first: asking for one the app does not have breaks connecting
// for everybody. So both switches are off unless set to exactly "on".

export const META_INSIGHT_SCOPES = { facebook: "read_insights", instagram: "instagram_manage_insights" } as const;
export const YOUTUBE_BASE_SCOPE = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
export const YOUTUBE_ANALYTICS_SCOPE = "https://www.googleapis.com/auth/yt-analytics.readonly";

const isOn = (name: string) => Deno.env.get(name) === "on";

/** Extra Meta permissions to ask at connect; empty unless META_INSIGHTS_SCOPES=on. */
export function metaInsightScopes(platform: "facebook" | "instagram"): string[] {
  return isOn("META_INSIGHTS_SCOPES") ? [META_INSIGHT_SCOPES[platform]] : [];
}

/** YouTube permissions to ask at connect; the Analytics one only when YOUTUBE_ANALYTICS_SCOPE=on. */
export function youtubeScopes(): string {
  return isOn("YOUTUBE_ANALYTICS_SCOPE") ? `${YOUTUBE_BASE_SCOPE} ${YOUTUBE_ANALYTICS_SCOPE}` : YOUTUBE_BASE_SCOPE;
}
