import test from "node:test";
import assert from "node:assert/strict";

import { songService } from "@/modules/songs";
import { artistService } from "@/modules/artists";
import { generateMetadata as generateSongMetadata } from "@/app/(pages)/[locale]/(songs)/song/[name]/[id]/page";
import { generateMetadata as generateArtistMetadata } from "@/app/(pages)/[locale]/(artists)/artist/[slug]/page";
import { generateMetadata as generateSongCatalogueMetadata } from "@/app/(pages)/[locale]/(songs)/song-catalogue/page";
import { generateMetadata as generateArtistCatalogueMetadata } from "@/app/(pages)/[locale]/(artists)/artist-catalogue/page";
import { loadArtistCatalogueSongs } from "@/app/(pages)/[locale]/(artists)/artist-catalogue/artist-catalogue.data";

test("song page smoke: metadata renders from SongService data", async (t) => {
  t.mock.method(songService, "getSongPage", async () => ({
    id: "song-17",
    mmid: 17,
    songName: "Test Song (စမ်းသပ်သီချင်း)",
    artistName: [{ name: "Test Artist", slug: "test-artist" }],
    albumName: "Test Album",
    genre: "Pop",
    imageLink: "https://example.com/song.jpg",
    about: "About the song",
    whenToListen: "Anytime",
    lyrics: "lyrics",
    romanized: "romanized",
    burmese: "V2 မြန်မာစာ metadata source",
    meaning: "meaning",
  }));

  const metadata = await generateSongMetadata(
    {
      params: Promise.resolve({ locale: "en", id: "17", name: "TestSong" }),
      searchParams: Promise.resolve({}),
    },
  );

  assert.equal(metadata.title, "Test Song (စမ်းသပ်သီချင်း) Lyrics – Test Artist");
  assert.match(String(metadata.description), /romanized pronunciation and English meaning/);
  assert.doesNotMatch(String(metadata.description), /V2 မြန်မာစာ metadata source/);
  assert.equal(metadata.openGraph?.title, metadata.title);
  assert.equal(metadata.openGraph?.description, metadata.description);
  assert.equal(
    metadata.alternates?.canonical,
    "https://www.romanizedmm.com/en/song/TestSong/17",
  );

  const burmese = await generateSongMetadata({
    params: Promise.resolve({ locale: "my", id: "17", name: "TestSong" }),
    searchParams: Promise.resolve({}),
  });
  assert.equal(burmese.title, "စမ်းသပ်သီချင်း (Test Song) သီချင်းစာသား – Test Artist");
  assert.match(String(burmese.description), /အင်္ဂလိပ်ဘာသာပြန်/);
  assert.equal(burmese.alternates?.canonical, "https://www.romanizedmm.com/my/song/TestSong/17");
  for (const option of ["burmese", "romanized", "meaning", "english"]) {
    const variant = await generateSongMetadata({
      params: Promise.resolve({ locale: "en", id: "17", name: "OldSlug" }),
      searchParams: Promise.resolve({ option }),
    });
    assert.deepEqual(variant.alternates, metadata.alternates);
  }
});

test("song metadata skips database lookups for malformed IDs", async (t) => {
  let calls = 0;
  t.mock.method(songService, "getSongPage", async () => { calls++; throw new Error("Unexpected lookup"); });
  for (const id of ["NaN", "not-a-song", "0", "-2", "1.5", "9007199254740992"]) {
    const metadata = await generateSongMetadata({
      params: Promise.resolve({locale: "en", id, name: "invalid"}),
      searchParams: Promise.resolve({}),
    });
    assert.equal(metadata.title, "Song");
  }
  assert.equal(calls, 0);
});

test("artist page smoke: metadata renders from ArtistService data", async (t) => {
  t.mock.method(artistService, "getBySlug", async () => ({
    id: "artist-1",
    name: "Test Artist",
    slug: "test-artist",
    imageLink: "https://example.com/artist.jpg",
    biography: "A test biography",
    biographyMy: "မြန်မာအဆိုတော်တစ်ဦး",
    type: "solo",
    musicGenre: ["Pop"],
    songs: [17],
    likes: 0,
  }));

  const metadata = await generateArtistMetadata({
    params: Promise.resolve({ locale: "en", slug: "test-artist" }),
    searchParams: Promise.resolve({}),
  });

  assert.equal(metadata.title, "Test Artist Songs & Lyrics");
  assert.match(String(metadata.description), /A test biography/);
  assert.equal(metadata.openGraph?.title, metadata.title);
  assert.equal(
    metadata.alternates?.canonical,
    "https://www.romanizedmm.com/en/artist/test-artist",
  );

  const burmese = await generateArtistMetadata({
    params: Promise.resolve({ locale: "my", slug: "test-artist" }),
    searchParams: Promise.resolve({}),
  });
  assert.equal(burmese.title, "Test Artist သီချင်းများ");
  assert.match(String(burmese.description), /မြန်မာအဆိုတော်တစ်ဦး/);
  assert.doesNotMatch(String(burmese.description), /A test biography/);
  assert.equal(burmese.alternates?.canonical, "https://www.romanizedmm.com/my/artist/test-artist");
});


test("artist catalogue batches unique song ids into one service call", async (t) => {
  const calls: number[][] = [];
  const songs = [{
    id: "song-17",
    mmid: 17,
    songName: "Song",
    artistName: [{ name: "Artist" }],
    genre: "Pop",
    about: "About",
    whenToListen: "Anytime",
    lyrics: "lyrics",
    romanized: "romanized",
    burmese: "burmese",
    meaning: "meaning",
  }];

  t.mock.method(songService, "getSongsByMmids", async (mmids: number[]) => {
    calls.push(mmids);
    return songs;
  });

  const result = await loadArtistCatalogueSongs([
    { songs: [17, 22] },
    { songs: [22, 31] },
  ]);

  assert.deepEqual(calls, [[17, 22, 31]]);
  assert.deepEqual(result, songs);
});

test("artist catalogue skips song lookup when the page has no songs", async (t) => {
  let calls = 0;

  t.mock.method(songService, "getSongsByMmids", async () => {
    calls += 1;
    return [];
  });

  const result = await loadArtistCatalogueSongs([
    { songs: [] },
    { songs: [] },
  ]);

  assert.deepEqual(result, []);
  assert.equal(calls, 0);
});

test("catalogue page metadata uses real pagination totals and excludes alternate sizes", async (t) => {
  const songs = Array.from({length: 15}, (_, ix) => ({mmid: ix + 1, songName: "Song " + ix, artistName: [{name: "Artist"}]}));
  t.mock.method(songService, "getCatalogueSongs", async () => songs);
  t.mock.method(artistService, "getCatalogue", async () => ({artists: [], totalPages: 2}));
  for (const [fn, path] of [
    [generateSongCatalogueMetadata, "song-catalogue"],
    [generateArtistCatalogueMetadata, "artist-catalogue"],
  ] as const) {
    const params = Promise.resolve({locale: "en"});
    const second = await fn({params, searchParams: Promise.resolve({page: "2"})});
    assert.equal(second.alternates?.canonical, `https://www.romanizedmm.com/en/${path}?page=2`);
    const outOfRange = await fn({params, searchParams: Promise.resolve({page: "5"})});
    assert.deepEqual(outOfRange.robots, { index: false, follow: true });
    const variant = await fn({params, searchParams: Promise.resolve({page: "2", limit: "20"})});
    assert.deepEqual(variant.robots, { index: false, follow: true });
  }
});
