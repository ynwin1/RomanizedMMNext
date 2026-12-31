import test from "node:test";
import assert from "node:assert/strict";
import Song from "@/modules/songs/infrastructure/song.model";
import { findRelatedSongs } from "@/modules/songs/infrastructure/related-songs.repository";
import { renderToStaticMarkup } from "react-dom/server";
import MoreSongs from "@/app/components/music-box/MoreSongs";

const database = require("@/infrastructure/database/mongodb") as typeof import("@/infrastructure/database/mongodb");
const songsModule = require("@/modules/songs") as typeof import("@/modules/songs");
const rows = [{mmid: 18, songName: "Next Song (မြန်မာ)", artistName: [{name: "Artist", slug: "artist"}]}];

test("related songs perform one bounded, projected database read, newest first", async t => {
  t.mock.method(database, "default", async () => {});
  const calls: unknown[] = [];
  t.mock.method(Song as unknown as {find: (filter: unknown) => unknown}, "find", (filter: unknown) => {
    calls.push(filter);
    return {
      sort: (order: unknown) => {
        calls.push(order);
        return {limit: (limit: number) => {
          calls.push(limit);
          return {select: (projection: string) => {
            calls.push(projection);
            return {maxTimeMS: (ms: number) => {
              calls.push(ms);
              return {lean: async () => rows};
            }};
          }};
        }};
      },
    };
  });
  assert.deepEqual(await findRelatedSongs([{name: "Artist", slug: "artist"}], 17), rows);
  assert.equal(calls.length, 5);
  assert.deepEqual(calls[0], {mmid: {$ne: 17}, $or: [
    {"artistName.slug": {$in: ["artist"]}},
    {artistName: {$elemMatch: {name: {$in: [/^Artist$/i]}, slug: {$in: [null, ""]}}}},
  ]});
  assert.deepEqual(calls.slice(1), [{mmid: -1}, 4, "mmid songName artistName imageLink -_id", 2000]);
});

test("empty artist input does not contact the database", async t => {
  t.mock.method(database, "default", async () => { throw new Error("unexpected connection"); });
  assert.deepEqual(await findRelatedSongs([], 17), []);
});

test("related lyrics render real locale-specific canonical anchors on the server", async t => {
  const calls: unknown[] = [];
  t.mock.method(songsModule, "getRelatedSongs", async (artists: unknown, id: unknown) => {
    calls.push([artists, id]); return rows;
  });
  const artists = [{name: "Artist", slug: "artist"}];
  for (const locale of ["en", "my"]) {
    const html = renderToStaticMarkup(await MoreSongs({artists, currentSongId: 17, locale}));
    assert.ok(html.includes(`href="/${locale}/song/NextSong/18"`));
    assert.ok(html.includes(locale === "en" ? "Related lyrics" : "ဆက်စပ်သီချင်းများ"));
  }
  assert.deepEqual(calls, [[artists,17],[artists,17]]);
});

test("empty results omit the section and unavailable related songs show a non-blocking status", async t => {
  const props = {artists: [{name: "Artist"}], currentSongId: 17, locale: "en"};
  t.mock.method(songsModule, "getRelatedSongs", async () => []);
  assert.equal(await MoreSongs(props), null);
  t.mock.method(songsModule, "getRelatedSongs", async () => {throw new Error("unavailable");});
  const errorHtml = renderToStaticMarkup(await MoreSongs(props));
  assert.ok(errorHtml.includes('role="status"'));
  assert.ok(errorHtml.includes("temporarily unavailable"));
  assert.ok(!errorHtml.includes("related-songs-heading"));
  const my = renderToStaticMarkup(await MoreSongs({...props, locale: "my"}));
  assert.ok(my.includes("ယာယီ မရနိုင်သေးပါ။"));
});
