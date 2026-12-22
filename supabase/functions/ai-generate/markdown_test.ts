import { assertEquals } from "jsr:@std/assert";
import { cleanTextOutput, stripMarkdown } from "./text.ts";

Deno.test("stripMarkdown removes bold, headings and star bullets", () => {
  assertEquals(stripMarkdown("1. **The Daily Grind Showcase**"), "1. The Daily Grind Showcase");
  assertEquals(stripMarkdown("__Hello__ world"), "Hello world");
  assertEquals(stripMarkdown("## Title\n\n* one\n* two\n- three\nend"), "Title\n\n- one\n- two\n- three\nend");
  assertEquals(stripMarkdown("#hashtag stays"), "#hashtag stays");
});

Deno.test("cleanTextOutput returns plain text for posts", () => {
  assertEquals(cleanTextOutput("post", "general", "**Big news**\nLine two").text, "Big news\nLine two");
});
