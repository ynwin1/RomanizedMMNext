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
  assert.deepEqual(seo.recording.byArtist, [{ name: "A" }, { name: "B" }]);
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


test("song graph joins both localized pages to a single recording and canonical artist identity", () => {
  const song = {...base, artistName: [{name: "Singer", slug: "a/b"}, {name: "Guest"}, {name: "Singer", slug: "a/b"}]};
  const en = songSeo(song, "en");
  const my = songSeo(song, "my");
  const id = en.canonical + "#recording";
  assert.equal(en.recording["@id"], id);
  assert.equal(my.recording["@id"], id);
  assert.deepEqual(my.recording.byArtist, [
    {name: "Singer", "@id": "https://www.romanizedmm.com/en/artist/a%2Fb#artist", url: "https://www.romanizedmm.com/my/artist/a%2Fb"},
    {name: "Guest"},
  ]);
  for (const [locale, seo] of [["en", en], ["my", my]] as const) {
    const graph = JSON.parse(jsonLdScriptValue(seo.graph));
    assert.equal(graph["@context"], "https://schema.org");
    assert.equal(graph["@graph"].length, 2);
    const [page, recording] = graph["@graph"];
    assert.equal(page["@id"], seo.canonical + "#webpage");
    assert.equal(page.inLanguage, locale);
    assert.deepEqual(page.mainEntity, {"@id": id});
    assert.deepEqual(recording.mainEntityOfPage, {"@id": page["@id"]});
    assert.equal(recording["@id"], id);
    assert.equal(recording["@context"], undefined);
  }
});

test("song structured data includes only valid track identities and optional image", () => {
  const spotify = "https://open.spotify.com/track/abc123";
  const apple = "https://music.apple.com/us/album/album/123?i=456";
  const seo = songSeo({...base, spotifyLink: spotify, appleMusicLink: apple, youtubeLink: ["https://www.youtube.com/watch?v=example"], imageLink: "https://images.example.test/song.jpg"}, "en");
  assert.deepEqual(seo.recording.sameAs, [spotify, apple]);
  assert.equal(seo.recording.image, "https://images.example.test/song.jpg");
  const bad = songSeo({...base, spotifyLink: "https://open.spotify.com/playlist/abc123", appleMusicLink: "https://music.apple.com/us/album/album/123", imageLink: "javascript:alert(1)", artistName: []}, "en");
  for (const field of ["sameAs", "image", "byArtist"]) assert.equal(Object.hasOwn(bad.recording, field), false);
});

test("structured graph never includes raw lyrics or private identifiers", () => {
  const seo = songSeo({...base, burmese: "LYRIC_SENTINEL"}, "en");
  assert.doesNotMatch(jsonLdScriptValue(seo.graph), /LYRIC_SENTINEL/);
});
