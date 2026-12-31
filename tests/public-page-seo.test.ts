import test from "node:test";
import assert from "node:assert/strict";
import { publicPageSeo, type PublicSeoPage } from "@/app/lib/public-page-seo";
import { metadataText } from "@/app/lib/seo-text";

test("public pages have distinct localized titles, descriptions and matching social previews", () => {
  const pages: PublicSeoPage[] = ["home", "songs", "artists", "about", "request", "playlists", "moods", "games", "guessSong", "guessLyrics"];
  const titles = new Set<string>();
  for (const page of pages) {
    const en = publicPageSeo(page, "en");
    const my = publicPageSeo(page, "my");
    for (const result of [en, my]) {
      const title = typeof result.title === "string" ? result.title : result.title.absolute;
      assert.ok(title);
      assert.equal(result.openGraph.title, title);
      assert.equal(result.openGraph.description, result.description);
      assert.ok(result.description.length <= 160, page);
      titles.add(title);
    }
    assert.match(my.description, /[\u1000-\u109f]/u);
    assert.notEqual(my.description, en.description);
    assert.match(en.openGraph.url, /^https:\/\/www\.romanizedmm\.com\/en(?:\/|$)/);
    assert.equal(my.openGraph.url, en.openGraph.url.replace("/en", "/my"));
    assert.equal(en.alternates.canonical, en.openGraph.url);
    assert.deepEqual(my.alternates.languages, { en: en.openGraph.url, my: my.openGraph.url });
    assert.deepEqual(en.openGraph.alternateLocale, ["my"]);
    assert.deepEqual(my.openGraph.alternateLocale, ["en"]);
  }
  assert.equal(titles.size, pages.length * 2);
});

test("metadata text normalizes whitespace and preserves Unicode graphemes when shortened", () => {
  assert.equal(metadataText("  Hello   world\n "), "Hello world");
  assert.equal(metadataText("abc👨‍👩‍👧‍👦defgh", 9), "abc…");
  assert.equal(metadataText("မြန်မာ", 2), "…");
  assert.equal(metadataText("hello world again", 13), "hello world…");
});
