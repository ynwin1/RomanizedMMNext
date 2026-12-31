import test from "node:test";
import assert from "node:assert/strict";
import { songSeo } from "@/app/lib/song-seo";
import { artistSeo, jsonLdScriptValue } from "@/app/lib/artist-seo";
import type { ArtistEntity } from "@/modules/artists/domain/artist.types";

const artist: ArtistEntity = {
  id: "artist-1", name: "Example Burmese Singer", slug: "example-singer",
  imageLink: "https://example.test/image.jpg", biography: "A singer from Myanmar.",
  type: "Singer", musicGenre: ["Pop"], songs: [17], likes: 0,
  socials: { youtube: "https://www.youtube.com/@example", spotify: "https://open.spotify.com/artist/abc" },
};

test("artist pages expose artist entities rather than incorrectly labelling artists as recordings", () => {
  const seo = artistSeo(artist, "my");
  assert.equal(seo.entity["@type"], "Person");
  assert.equal(seo.canonical, "https://www.romanizedmm.com/my/artist/example-singer");
  assert.deepEqual(seo.alternateLanguages, {
    en: "https://www.romanizedmm.com/en/artist/example-singer",
    my: seo.canonical,
  });
  assert.equal(seo.entity["@id"], "https://www.romanizedmm.com/en/artist/example-singer#artist");
  assert.deepEqual(seo.entity.sameAs, ["https://www.youtube.com/@example", "https://open.spotify.com/artist/abc"]);
});

test("band pages use MusicGroup and omit unverifiable social links", () => {
  const seo = artistSeo({
    ...artist, type: "Band", socials: { facebook: "javascript:alert(1)" },
  }, "en");
  assert.equal(seo.entity["@type"], "MusicGroup");
  assert.equal("sameAs" in seo.entity, false);
});

test("artist JSON-LD escapes HTML-sensitive strings while preserving parsed JSON", () => {
  const seo = artistSeo({ ...artist, biography: "</script><script>alert(1)</script>" }, "en");
  const serialized = jsonLdScriptValue(seo.entity);
  assert.doesNotMatch(serialized, /</);
  assert.equal(JSON.parse(serialized).description, "</script><script>alert(1)</script>");
});

test("artist titles describe the songs catalogue and bios follow the locale", () => {
  const bilingual = { ...artist, biographyMy: "မြန်မာအဆိုတော်တစ်ဦး ဖြစ်ပါသည်။" };
  const en = artistSeo(bilingual, "en");
  const my = artistSeo(bilingual, "my");
  assert.equal(en.title, "Example Burmese Singer Songs & Lyrics");
  assert.equal(my.title, "Example Burmese Singer သီချင်းများ");
  assert.match(en.description, /A singer from Myanmar/);
  assert.match(my.description, /မြန်မာအဆိုတော်တစ်ဦး/);
  assert.doesNotMatch(my.description, /A singer from Myanmar/);
  assert.doesNotMatch(artistSeo(artist, "my").description, /A singer from Myanmar/);
  const long = artistSeo({ ...artist, biography: "A long biography ".repeat(50) }, "en");
  assert.ok(long.description.length <= 160);
  assert.equal(long.entity.description, "A long biography ".repeat(50).trim());
});


test("artist schema uses known group types and does not assume unknown artists are people", () => {
  for (const type of ["Band", "Duo", "Trio"]) {
    const seo = artistSeo({...artist, type}, "en");
    assert.equal(seo.entity["@type"], "MusicGroup");
    assert.deepEqual(seo.entity.genre, ["Pop"]);
  }
  assert.equal(artistSeo({...artist, type: "Studio"}, "en").entity["@type"], "Organization");
  assert.equal(artistSeo({...artist, type: "unknown"}, "en").entity["@type"], "Thing");
  assert.equal("genre" in artistSeo(artist, "en").entity, false);
});

test("artist graph links only songs actually rendered, with the recording IDs used on song pages", () => {
  const song = {mmid: 17, songName: "Example Song (မြန်မာ)", artistName: [{name: artist.name, slug: artist.slug}]};
  const other = {mmid: 19, songName: "Second Song"};
  const listed = [song, other, song, {mmid: -1, songName: "Invalid"}];
  const seo = artistSeo({...artist, songs: [17, 99]}, "my", listed);
  const recording = songSeo(song, "en").recording;
  assert.equal(recording.byArtist?.[0]["@id"], seo.entity["@id"]);
  const [page, entity] = JSON.parse(jsonLdScriptValue(seo.graph))["@graph"];
  assert.deepEqual(page.mainEntity, {"@id": seo.entity["@id"]});
  assert.equal(page.inLanguage, "my");
  assert.deepEqual(entity.mainEntityOfPage, {"@id": page["@id"]});
  assert.deepEqual(page.mentions, [
    {"@type": "MusicRecording", "@id": recording["@id"], name: song.songName, url: "https://www.romanizedmm.com/my/song/ExampleSong/17"},
    {"@type": "MusicRecording", "@id": "https://www.romanizedmm.com/en/song/SecondSong/19#recording", name: other.songName, url: "https://www.romanizedmm.com/my/song/SecondSong/19"},
  ]);
  assert.equal(JSON.parse(jsonLdScriptValue(artistSeo(artist, "en").graph))["@graph"][0].mentions, undefined);
});

test("artist graph biography reflects the actual locale and its fallback", () => {
  const bilingual = {...artist, biographyMy: "မြန်မာ အတ္ထုပ္ပတ္တိ"};
  assert.equal(artistSeo(bilingual, "my").entity.description, bilingual.biographyMy);
  assert.equal(artistSeo(artist, "my").entity.description, artist.biography);
  const invalid = artistSeo({...artist, imageLink: "https://", socials: {youtube: "https://user:secret@example.test"}}, "en");
  assert.equal("image" in invalid.entity, false);
  assert.equal("sameAs" in invalid.entity, false);
});
