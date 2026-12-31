import test from "node:test";
import assert from "node:assert/strict";
import { buildPublicSitemap, loadPublicSitemap } from "@/app/lib/public-sitemap";
import { songSeo } from "@/app/lib/song-seo";
import { isAnonymousSeoRoute } from "@/shared/seo-public-routes";

test("sitemap has only canonical bilingual song links without lyric option duplicates", () => {
  const songs = [
    { mmid: 17, songName: "A Hnaung A Phweh (အနှောင်အဖွဲ့)" },
    { mmid: 19, songName: "Lost in Universe" },
  ];
  const routes = buildPublicSitemap(songs);
  assert.equal(routes.length, 16);
  assert.equal(new Set(routes.map(route => route.url)).size, routes.length);
  for (const song of songs) for (const locale of ["en", "my"]) {
    const canonical = songSeo({ ...song, artistName: [] }, locale).canonical;
    const row = routes.find(route => route.url === canonical);
    assert.ok(row, canonical);
    assert.deepEqual(row.alternates?.languages, songSeo({ ...song, artistName: [] }, locale).alternateLanguages);
  }
  assert.ok(routes.every(route => !route.url.includes("?")));
  assert.ok(routes.every(route => route.lastModified === undefined), "never invent modification timestamps");
});

test("sitemap is deterministic, deduplicates songs, and retains root pages on empty catalogue", () => {
  const empty = buildPublicSitemap([]);
  assert.equal(empty.length, 12);
  const repeated = buildPublicSitemap([{ mmid: 1, songName: "First Song" }, { mmid: 1, songName: "First Song" }, { mmid: -3, songName: "Invalid" }]);
  assert.equal(repeated.length, 14);
  assert.equal(repeated.filter(item => item.url.includes("/song/")).length, 2);
});

test("artist profiles appear exactly once per locale with matching language alternates", () => {
  const routes = buildPublicSitemap([], [{ slug: "example-artist" }, { slug: "example-artist" }, { slug: "" }, { slug: "myanmar-band" }]);
  assert.equal(routes.length, 16);
  const en = routes.find(route => route.url === "https://www.romanizedmm.com/en/artist/example-artist");
  assert.ok(en);
  assert.deepEqual(en.alternates?.languages, {
    en: "https://www.romanizedmm.com/en/artist/example-artist",
    my: "https://www.romanizedmm.com/my/artist/example-artist",
  });
  assert.equal(routes.filter(route => route.url.includes("/artist/example-artist")).length, 2);
  assert.ok(routes.every(route => !route.url.includes("?")));
});

test("song sitemap uses genuine update timestamps on each locale without inventing dates", () => {
  const when = new Date("2026-09-01T12:00:00.000Z");
  const routes = buildPublicSitemap([
    { mmid: 41, songName: "Song A", updatedAt: when },
    { mmid: 42, songName: "Song B" },
    { mmid: 43, songName: "Song C", updatedAt: new Date("invalid") },
    { mmid: 44, songName: "Song D", updatedAt: new Date("2999-01-01") },
  ]);
  const songs = routes.filter(row => row.url.includes("/song/"));
  assert.equal(songs.length, 8);
  assert.equal(songs.filter(row => row.url.includes("/SongA/")).length, 2);
  assert.ok(songs.filter(row => row.url.includes("/SongA/")).every(row => (row.lastModified as Date)?.getTime() === when.getTime()));
  assert.ok(songs.filter(row => !row.url.includes("/SongA/")).every(row => row.lastModified === undefined));
  assert.ok(routes.filter(row => !row.url.includes("/song/")).every(row => row.lastModified === undefined));
});

test("every public sitemap URL bypasses the Clerk browser handshake", () => {
  const routes = buildPublicSitemap(
    [{ mmid: 202, songName: "Elysian Veil" }],
    [{ slug: "myo-gyi" }, { slug: "bunny-phyoe" }],
  );
  for (const route of routes) {
    assert.equal(isAnonymousSeoRoute(new URL(route.url).pathname), true, route.url);
  }
});

test("sitemap fetches every artist catalogue page and fails instead of returning partial data", async () => {
  const calls: number[] = [];
  const songs = async () => [{ mmid: 12, songName: "Example Song" }];
  const artists = async (page: number, limit: number) => {
    assert.equal(limit, 500);
    calls.push(page);
    return { artists: [{ slug: `artist-${page}` }], totalPages: 3 };
  };
  const rows = await loadPublicSitemap(songs, artists);
  assert.deepEqual(calls, [1, 2, 3]);
  assert.equal(rows.length, 20);
  await assert.rejects(loadPublicSitemap(songs, async page => {
    if (page === 2) throw new Error("artist database unavailable");
    return { artists: [{ slug: "artist-1" }], totalPages: 2 };
  }), /artist database unavailable/);
  await assert.rejects(loadPublicSitemap(async () => { throw new Error("song database unavailable"); }, artists), /song database unavailable/);
});

test("sitemap uses canonical paths for special characters and skips invalid records", () => {
  const rows = buildPublicSitemap([{mmid: 1, songName: "A # B? (မြန်မာ)"}, {mmid: 2, songName: " "}], [{slug:"a & b"}]);
  const song = rows.find(row => row.url.includes("/en/song/"));
  assert.equal(song?.url, "https://www.romanizedmm.com/en/song/A%23B%3F/1");
  assert.equal(rows.filter(row => row.url.includes("/song/")).length, 2);
  assert.ok(rows.some(row => row.url === "https://www.romanizedmm.com/my/artist/a%20%26%20b"));
});
