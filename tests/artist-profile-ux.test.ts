import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {artistBiographyForLocale} from "@/app/(pages)/[locale]/(artists)/artist/[slug]/artist-profile-content";

test("artist biography uses Burmese copy when available and falls back to English", () => {
  const artist = {biography: "English life story", biographyMy: "မြန်မာ အတ္ထုပ္ပတ္တိ"};
  assert.equal(artistBiographyForLocale(artist, "my"), artist.biographyMy);
  assert.equal(artistBiographyForLocale(artist, "en"), artist.biography);
  assert.equal(artistBiographyForLocale({biography: "English life story", biographyMy: "  "}, "my"), "English life story");
  assert.equal(artistBiographyForLocale({}, "en"), "");
});

test("artist profiles support missing photos, biographies, and songs without losing navigation", () => {
  const page = readFileSync("app/(pages)/[locale]/(artists)/artist/[slug]/page.tsx", "utf8");
  const biography = readFileSync("app/components/artist/biography.tsx", "utf8");
  const songCard = readFileSync("app/components/artist/SongCard.tsx", "utf8");
  assert.match(page, /src \? <Image/);
  assert.match(page, /biography\.trim\(\) &&/);
  assert.match(page, /artistSongs\.length \?/);
  assert.match(page, /No songs listed yet/);
  assert.match(page, /artist-catalogue/);
  assert.match(page, /song-request/);
  assert.match(page, /jsonLdScriptValue\(seo\.graph\)/);
  assert.match(page, /grid-cols-1 gap-3 md:grid-cols-2/);
  assert.match(biography, /aria-expanded={showMore}/);
  assert.match(songCard, /songPath\(songName, mmid\)/);
});

test("artist songs are searchable by song and collaborating credit, with bounded pages", async () => {
  const { paginateArtistSongs } = await import("@/app/(pages)/[locale]/(artists)/artist/[slug]/artist-profile-content");
  const songs = Array.from({length: 30}, (_, i) => ({ songName: "Song " + i, coArtists: i % 2 ? ["Team 143"] : ["Eternal Gosh"] }));
  const initial = paginateArtistSongs(songs, "", "1");
  assert.equal(initial.songs.length, 24);
  assert.equal(initial.pages, 2);
  assert.equal(paginateArtistSongs(songs, "", "999").songs.length, 6);
  assert.equal(paginateArtistSongs(songs, " team 143 ", "bad").matches, 15);
  assert.equal(paginateArtistSongs(songs, "no match", "1").songs.length, 0);
});

test("artist biography appears above the song catalogue when present", () => {
  const page = readFileSync("app/(pages)/[locale]/(artists)/artist/[slug]/page.tsx", "utf8");
  const biography = page.indexOf("<Biography biography={biography}");
  const songs = page.indexOf('<section aria-labelledby="artist-songs-title"');
  assert.ok(biography >= 0 && songs >= 0 && biography < songs);
});
