import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { checkFeedUrl, feedBackoffMinutes, fetchFeed, FeedError, isBlockedIp, MAX_FEED_BYTES, parseFeed, stripHtml } from "./rss.ts";

// ── SSRF guard ──────────────────────────────────────────────────────

Deno.test("private, loopback, link-local and metadata addresses are blocked", () => {
  for (
    const ip of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
      "224.0.0.1", "255.255.255.255", "198.18.0.1", "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1",
      "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2002:c0a8:0101::1", "2001:db8::1",
      "not-an-ip", "1.2.3", "fe80::1%eth0",
    ]
  ) assert(isBlockedIp(ip), ip);
});

Deno.test("public addresses are allowed", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "151.101.1.69", "172.32.0.1", "2606:4700:4700::1111", "2a00:1450:4001:80b::200e"]) {
    assert(!isBlockedIp(ip), ip);
  }
});

Deno.test("checkFeedUrl refuses bad schemes, logins, ports and local names", () => {
  const bad = [
    "ftp://example.com/feed", "file:///etc/passwd", "javascript:alert(1)", "gopher://x.com", "https://user:pw@example.com/rss",
    "http://localhost/feed", "http://foo.localhost/", "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/",
    "http://169.254.169.254/latest/meta-data", "http://metadata.google.internal/", "http://example.com:22/", "http://intranet/",
    "not a url", "",
  ];
  for (const u of bad) assertThrows(() => checkFeedUrl(u), FeedError, undefined, u);
  assertEquals(checkFeedUrl(" https://example.com/feed.xml#top ").href, "https://example.com/feed.xml");
  assertEquals(checkFeedUrl("http://example.com:8080/rss").port, "8080");
});

const publicDns = async (host: string) => (host === "inside.example" ? ["10.0.0.5"] : host === "mixed.example" ? ["8.8.8.8", "::1"] : ["93.184.215.14"]);

function fakeFetch(routes: Record<string, () => Response>): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    assertEquals(init?.redirect, "manual");
    const route = routes[url];
    return Promise.resolve(route ? route() : new Response("missing", { status: 404 }));
  }) as typeof fetch;
}

Deno.test("names that resolve to private addresses are blocked before any request", async () => {
  let called = false;
  const fetcher = (() => {
    called = true;
    return Promise.resolve(new Response(""));
  }) as typeof fetch;
  await assertRejects(() => fetchFeed("https://inside.example/feed", { resolve: publicDns, fetcher }), FeedError, "cannot be used");
  await assertRejects(() => fetchFeed("https://mixed.example/feed", { resolve: publicDns, fetcher }), FeedError, "cannot be used");
  assert(!called);
});

Deno.test("a redirect to a private address is blocked", async () => {
  const fetcher = fakeFetch({
    "https://news.example/feed": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }),
  });
  await assertRejects(() => fetchFeed("https://news.example/feed", { resolve: publicDns, fetcher }), FeedError, "cannot be used");
  const toInside = fakeFetch({
    "https://news.example/feed": () => new Response(null, { status: 301, headers: { location: "https://inside.example/x" } }),
  });
  await assertRejects(() => fetchFeed("https://news.example/feed", { resolve: publicDns, fetcher: toInside }), FeedError, "cannot be used");
});

Deno.test("redirects are followed at most 5 times", async () => {
  const routes: Record<string, () => Response> = {};
  for (let i = 0; i < 7; i++) {
    routes[`https://news.example/r${i}`] = () => new Response(null, { status: 302, headers: { location: `/r${i + 1}` } });
  }
  routes["https://news.example/r5"] = () => new Response("<rss><channel><title>T</title></channel></rss>", { status: 200 });
  const ok = await fetchFeed("https://news.example/r0", { resolve: publicDns, fetcher: fakeFetch(routes) });
  assertEquals(ok.url, "https://news.example/r5");
  routes["https://news.example/r5"] = () => new Response(null, { status: 302, headers: { location: "/r6" } });
  await assertRejects(() => fetchFeed("https://news.example/r0", { resolve: publicDns, fetcher: fakeFetch(routes) }), FeedError, "too many");
});

Deno.test("bodies over 2 MB are refused, with or without a length header", async () => {
  const big = "x".repeat(MAX_FEED_BYTES + 10);
  const declared = fakeFetch({ "https://news.example/a": () => new Response("x", { headers: { "content-length": String(MAX_FEED_BYTES + 1) } }) });
  await assertRejects(() => fetchFeed("https://news.example/a", { resolve: publicDns, fetcher: declared }), FeedError, "2 MB");
  const streamed = fakeFetch({
    "https://news.example/b": () =>
      new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } })),
  });
  await assertRejects(() => fetchFeed("https://news.example/b", { resolve: publicDns, fetcher: streamed }), FeedError, "2 MB");
});

Deno.test("a slow website times out", async () => {
  const slow = ((_: string, init?: RequestInit) =>
    new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
  await assertRejects(() => fetchFeed("https://news.example/slow", { resolve: publicDns, fetcher: slow, timeoutMs: 50 }), FeedError, "10 seconds");
});

Deno.test("304 keeps the old etag, errors are reported", async () => {
  const f = fakeFetch({
    "https://news.example/same": () => new Response(null, { status: 304 }),
    "https://news.example/gone": () => new Response("no", { status: 500 }),
  });
  const r = await fetchFeed("https://news.example/same", { resolve: publicDns, fetcher: f, etag: '"v1"' });
  assertEquals([r.status, r.etag], [304, '"v1"']);
  await assertRejects(() => fetchFeed("https://news.example/gone", { resolve: publicDns, fetcher: f }), FeedError, "500");
});

// ── Parser ──────────────────────────────────────────────────────────

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE rss [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
  <title>Daily &amp; News</title>
  <link>https://news.example/</link>
  <item>
    <title><![CDATA[First <b>story</b> &amp; more]]></title>
    <link>/2026/first</link>
    <guid isPermaLink="false">id-1</guid>
    <pubDate>Mon, 21 Dec 2026 10:00:00 +0000</pubDate>
    <description>&lt;p&gt;Hello &lt;script&gt;alert(1)&lt;/script&gt;world&amp;nbsp;&amp;rsquo;s &lt;img src="/a.jpg"&gt;&lt;/p&gt;</description>
    <enclosure url="https://cdn.example/one.png" type="image/png" length="1"/>
  </item>
  <item>
    <title>Second &lol2;</title>
    <link>javascript:alert(1)</link>
    <description><![CDATA[<p>Body <img src='https://cdn.example/two.jpg'></p>]]></description>
    <media:thumbnail url="https://cdn.example/thumb.jpg"/>
  </item>
  <item><title>Third</title><link>https://news.example/3</link><description>&lt;img src="/three.jpg"&gt; text</description></item>
  <item><title>First again</title><guid>id-1</guid></item>
  <item></item>
</channel>
</rss>`;

Deno.test("RSS 2.0: titles, links, images, dates, de-duplication", () => {
  const f = parseFeed(RSS, "https://news.example/feed");
  assertEquals(f.kind, "rss");
  assertEquals(f.title, "Daily & News");
  assertEquals(f.site_url, "https://news.example/");
  assertEquals(f.items.length, 3);
  const [a, b, c] = f.items;
  assertEquals(a.guid, "id-1");
  assertEquals(a.title, "First story & more");
  assertEquals(a.link, "https://news.example/2026/first");
  assertEquals(a.summary, "Hello world ’s");
  assertEquals(a.image_url, "https://cdn.example/one.png");
  assertEquals(a.published_at, "2026-12-21T10:00:00.000Z");
  assertEquals(b.link, null); // javascript: is dropped
  assertEquals(b.title, "Second &lol2;"); // entity definitions are never expanded
  assertEquals(b.image_url, "https://cdn.example/thumb.jpg");
  assertEquals(c.guid, "https://news.example/3");
  assertEquals(c.image_url, "https://news.example/three.jpg");
});

Deno.test("Atom: alternate link, content, updated date, thumbnails", () => {
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
    <title type="html">Blog &lt;b&gt;X&lt;/b&gt;</title>
    <link rel="self" href="https://blog.example/atom.xml"/><link rel="alternate" href="https://blog.example/"/>
    <entry><id>tag:blog.example,2026:1</id><title>Post one</title>
      <link rel="alternate" type="text/html" href="https://blog.example/p1"/><link rel="edit" href="https://blog.example/e1"/>
      <updated>2026-12-20T08:30:00Z</updated>
      <content type="html">&lt;p&gt;Content &lt;img src="https://blog.example/i.png"&gt;&lt;/p&gt;</content>
    </entry>
    <entry><id>tag:2</id><title>Two</title><link href="p2"/><published>not a date</published>
      <media:group><media:thumbnail url="https://blog.example/t2.png"/></media:group><summary>Short</summary></entry>
  </feed>`;
  const f = parseFeed(atom, "https://blog.example/atom.xml");
  assertEquals([f.kind, f.title, f.site_url], ["atom", "Blog X", "https://blog.example/"]);
  assertEquals(f.items.map((i) => [i.guid, i.link, i.image_url, i.published_at, i.summary]), [
    ["tag:blog.example,2026:1", "https://blog.example/p1", "https://blog.example/i.png", "2026-12-20T08:30:00.000Z", "Content"],
    ["tag:2", "https://blog.example/p2", "https://blog.example/t2.png", null, "Short"],
  ]);
});

Deno.test("RSS 1.0 items and the 50 item cap", () => {
  const rdf = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><channel><title>R</title></channel>` +
    Array.from({ length: 70 }, (_, i) => `<item rdf:about="https://r.example/${i}"><title>T${i}</title><link>https://r.example/${i}</link></item>`).join("") +
    `</rdf:RDF>`;
  const f = parseFeed(rdf, "https://r.example/rdf");
  assertEquals(f.items.length, 50);
  assertEquals(f.items[0].guid, "https://r.example/0");
});

Deno.test("HTML pages and broken input are refused or survive", () => {
  assertThrows(() => parseFeed("<html><body>Hi</body></html>", "https://x.example/"), FeedError, "not an RSS");
  assertThrows(() => parseFeed("", "https://x.example/"), FeedError);
  const broken = parseFeed("<rss><channel><title>B</title><item><title>Open <b>tag", "https://x.example/");
  assertEquals(broken.items.length, 1);
  const deep = parseFeed("<rss><channel>" + "<a>".repeat(5000) + "</channel></rss>", "https://x.example/");
  assertEquals(deep.items.length, 0);
});

Deno.test("stripHtml removes markup and caps the length", () => {
  assertEquals(stripHtml("<style>p{}</style><p>A&amp;B</p><br>C&#x1F600;&#0;&#xD800;"), "A&B C😀");
  assertEquals(stripHtml("<a href='x' onclick=\"y\">link</a> <iframe src=x></iframe>end"), "link end");
  assertEquals(stripHtml("x".repeat(600), 10).length, 10);
  assertEquals(stripHtml("1 < 2 and <unclosed"), "1 2 and");
});

Deno.test("back-off doubles from 30 minutes up to one day", () => {
  assertEquals([0, 1, 2, 3, 6, 20].map(feedBackoffMinutes), [30, 60, 120, 240, 1440, 1440]);
});
