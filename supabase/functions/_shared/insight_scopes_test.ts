import { assertEquals } from "jsr:@std/assert@1";
import { metaScopes } from "./inbox_meta.ts";
import { youtubeScopes } from "./insight_scopes.ts";

const FLAGS = ["META_INSIGHTS_SCOPES", "YOUTUBE_ANALYTICS_SCOPE", "META_INBOX_ENABLED", "META_WHATSAPP_LOGIN_ENABLED"];
function withEnv(env: Record<string, string>, run: () => void) {
  const before = FLAGS.map((k) => [k, Deno.env.get(k)] as const);
  for (const k of FLAGS) Deno.env.delete(k);
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  try {
    run();
  } finally {
    for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

// Written out in full on purpose: a change to what real users are asked at login must fail here.
const FACEBOOK = "pages_show_list,pages_manage_posts,pages_read_engagement,pages_read_user_content";
const INSTAGRAM = "instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement";
const YOUTUBE = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";

Deno.test("with no switch set, the login asks exactly what it asked before", () => {
  withEnv({}, () => assertEquals([metaScopes("facebook"), metaScopes("instagram"), youtubeScopes()], [FACEBOOK, INSTAGRAM, YOUTUBE]));
});

Deno.test("any value other than on leaves the permissions unchanged", () => {
  for (const v of ["true", "1", "ON", "off", ""]) {
    withEnv({ META_INSIGHTS_SCOPES: v, YOUTUBE_ANALYTICS_SCOPE: v }, () =>
      assertEquals([metaScopes("facebook"), metaScopes("instagram"), youtubeScopes()], [FACEBOOK, INSTAGRAM, YOUTUBE]));
  }
});

Deno.test("each switch adds only its own permission", () => {
  withEnv({ META_INSIGHTS_SCOPES: "on" }, () => {
    assertEquals(metaScopes("facebook"), `${FACEBOOK},read_insights`);
    assertEquals(metaScopes("instagram"), `${INSTAGRAM},instagram_manage_insights`);
    assertEquals(youtubeScopes(), YOUTUBE);
  });
  withEnv({ YOUTUBE_ANALYTICS_SCOPE: "on" }, () => {
    assertEquals(youtubeScopes(), `${YOUTUBE} https://www.googleapis.com/auth/yt-analytics.readonly`);
    assertEquals(metaScopes("facebook"), FACEBOOK);
  });
  withEnv({ META_INSIGHTS_SCOPES: "on", META_INBOX_ENABLED: "true" }, () =>
    assertEquals(metaScopes("facebook"), `${FACEBOOK},pages_messaging,pages_manage_metadata,pages_manage_engagement,read_insights`));
});
