import test from "node:test";
import assert from "node:assert/strict";
import { songSeo, jsonLdScriptValue } from "@/app/lib/song-seo";

const base = { mmid: 17, songName: "A Hnaung A Phweh (အနှောင်အဖွဲ့)", artistName: [{ name: "Singer" }] };

test("song SEO includes Burmese and romanized names and stable locale-specific canonical URLs", () => {
  const en = songSeo(base, "en");
  const my = songSeo(base, "my");
  assert.equal(en.title, "A Hnaung A Phweh (အနှောင်အဖွဲ့) Lyrics – Singer");
  assert.equal(my.title, "အနှောင်အဖွဲ့ (A Hnaung A Phweh) သီချင်းစာသား – Singer");
  assert.match(en.description, /romanized pronunciation and English meaning/);
  assert.match(my.description, /အင်္ဂလိပ်ဘာသာပြန်/);
  assert.match(my.description, /အနှောင်အဖွဲ့/);
  assert.equal(en.canonical, "https://www.romanizedmm.com/en/song/AHnaungAPhweh/17");
  assert.equal(my.canonical, "https://www.romanizedmm.com/my/song/AHnaungAPhweh/17");
  assert.deepEqual(en.alternateLanguages, { en: en.canonical, my: my.canonical });
  assert.deepEqual(my.recording.alternateName, ["A Hnaung A Phweh", "အနှောင်အဖွဲ့"]);
});

test("song SEO handles missing Burmese title and multiple artist names without inventing translations", () => {
  const seo = songSeo({ mmid: 19, songName: "Lost in Universe", artistName: [{ name: "A" }, { name: "B" }] }, "en");
  assert.equal(seo.title, "Lost in Universe Lyrics & Meaning – A, B");
  assert.deepEqual(seo.recording.alternateName, ["Lost in Universe"]);
  assert.deepEqual(seo.recording.byArtist, [{ "@type": "MusicGroup", name: "A" }, { "@type": "MusicGroup", name: "B" }]);
});

test("structured data remains JSON and escapes HTML-significant less-than characters", () => {
  const encoded = jsonLdScriptValue({ description: "</script><script>alert(1)</script>" });
  assert.doesNotMatch(encoded, /</);
  assert.deepEqual(JSON.parse(encoded), { description: "</script><script>alert(1)</script>" });
});

test("lyrics themselves are not included in metadata and long descriptions retain the format cue", () => {
  const seo = songSeo({
    ...base,
    songName: "A particularly long song title ".repeat(5),
    artistName: [{ name: "A long artist name ".repeat(5) }],
    burmese: "EXCERPT_SENTINEL",
  }, "en");
  assert.ok(seo.description.length <= 160);
  assert.match(seo.description, /romanized pronunciation and English meaning/);
  assert.doesNotMatch(seo.description, /EXCERPT_SENTINEL/);
  assert.match(seo.title, /A long artist name/);
});

test("Burmese metadata stays localized for songs without a Burmese title or an artist", () => {
  const seo = songSeo({ mmid: 19, songName: "Lost in Universe", artistName: [] }, "my");
  assert.equal(seo.title, "Lost in Universe သီချင်းစာသား");
  assert.match(seo.description, /မြန်မာသီချင်းစာသား/);
  assert.doesNotMatch(seo.description, /by undefined/);
  assert.ok(seo.description.length <= 160);
});

test("legacy canonical slug and recording identity remain unchanged", () => {
  const seo = songSeo({ ...base, songName: "Nge Bawa Myar Tho' (မြန်မာ)" }, "en");
  assert.equal(seo.canonical, "https://www.romanizedmm.com/en/song/NgeBawaMyarTho'/17");
  assert.equal(seo.recording.name, "မြန်မာ (Nge Bawa Myar Tho')");
});
