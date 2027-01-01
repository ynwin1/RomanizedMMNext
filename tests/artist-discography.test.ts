import test from "node:test";
import assert from "node:assert/strict";
import { buildArtistDiscography } from "@/modules/songs/application/artist-discography";
import type { SongSummary } from "@/modules/songs/application/song.dto";

const one = { id: "507f191e810c19729de860ec", slug: "one", name: "One", aliases: ["Known alias"], songs: [3, 4, 5, 7] };
const two = { id: "507f191e810c19729de860ed", slug: "two", name: "Two" };
const song = (mmid: number, artistName: SongSummary["artistName"], songName = "Song " + mmid): SongSummary => ({ mmid, songName, artistName });

test("discography finds explicit forward credits even without reverse references, preserving vetted legacy references", () => {
  const rows = [
    song(1, [{ name: "Previous spelling", slug: one.slug, artistId: one.id }]),
    song(2, [{ name: "Known alias", slug: one.slug }]),
    song(3, [{ name: "Known alias" }]),
    song(4, [{ name: "Different artist" }]),
    song(5, [{ name: "One", slug: two.slug, artistId: two.id }]),
    song(6, [{ name: "One" }]),
    song(7, [{ name: "One", slug: one.slug, artistId: two.id }]),
    song(1, [{ name: "One", slug: one.slug }]),
    song(8, [null as any, { name: "One", slug: one.slug }]),
  ];
  const result = buildArtistDiscography(one, rows, [one, two]);
  assert.deepEqual(result.songs.map(s => s.mmid), [1, 2, 3, 8]);
  const ambiguous = buildArtistDiscography(one, rows, [one, { ...two, aliases: ["Known alias"] }]);
  assert.deepEqual(ambiguous.songs.map(s => s.mmid), [1, 2, 8]);
});

test("collaboration counts are per-song and only link coherent known profiles", () => {
  const result = buildArtistDiscography(one, [
    song(1, [{ name: "One", slug: one.slug, artistId: one.id },
      { name: "Two", slug: two.slug, artistId: two.id }, { name: "Two", slug: two.slug }, { name: "Unlinked" }]),
    song(2, [{ name: "One", slug: one.slug }, { name: "Two", slug: two.slug }]),
    song(3, [{ name: "One", slug: one.slug }, { name: "Unverified", slug: two.slug }]),
    song(4, [{ name: "One", slug: one.slug }, { name: "One", slug: one.slug, artistId: two.id }]),
  ], [one, two]);
  assert.deepEqual(result.collaborators, [{ id: two.id, name: two.name, slug: two.slug, songs: 2 }]);
  assert.deepEqual(result.songs[0].coArtists, ["Two", "Unlinked"]);
  assert.equal(result.collaborationSongs, 3);
  assert.deepEqual(result.songs[3].coArtists, []);
});
