import test from "node:test";
import assert from "node:assert/strict";
import { buildArtistCatalogueCoverage, filterArtistCatalogue, type ArtistCatalogueOptions } from "@/modules/songs/application/artist-catalogue-coverage";
import { buildArtistDiscography } from "@/modules/songs/application/artist-discography";
import { listArtistCatalogueCoverage } from "@/modules/songs/infrastructure/artist-catalogue-coverage.repository";
import Song from "@/modules/songs/infrastructure/song.model";
import type { ArtistCatalogueProfile } from "@/modules/artists/application/artist.dto";
import type { SongSummary } from "@/modules/songs/application/song.dto";

const one: ArtistCatalogueProfile = { id: "507f191e810c19729de860ec", slug: "one", name: "One", aliases: ["Known alias"], nameMy: "မြန်မာ", type: "Band", songs: [3, 4, 5], musicGenre: ["Rock"] };
const two: ArtistCatalogueProfile = { id: "507f191e810c19729de860ed", slug: "two", name: "Two", type: "Singer", songs: [], musicGenre: [] };
const three: ArtistCatalogueProfile = { id: "507f191e810c19729de860ee", slug: "three", name: "Three", songs: [], musicGenre: [] };
const profiles = [one, two, three];
const rows: SongSummary[] = [
  { mmid: 1, songName: "Song 1", artistName: [{ name: "Old spelling", slug: one.slug, artistId: one.id }, { name: two.name, slug: two.slug }] },
  { mmid: 2, songName: "Song 2", artistName: [{ name: "Known alias", slug: one.slug }, { name: two.name, slug: two.slug, artistId: one.id }] },
  { mmid: 3, songName: "Song 3", artistName: [{ name: "Known alias" }, { name: two.name }] },
  { mmid: 4, songName: "Song 4", artistName: [{ name: "Different" }] },
  { mmid: 5, songName: "Song 5", artistName: [{ name: "One", slug: two.slug, artistId: two.id }] },
  { mmid: 6, songName: "Song 6", artistName: [{ name: "One" }] },
];
const base: ArtistCatalogueOptions = { page: 1, limit: 10, q: "", sort: "name", coverage: "all", type: "" };

test("directory retains zero-song artists and exactly agrees with profile counts without trusting stale reverse lists", () => {
  const entries = buildArtistCatalogueCoverage(profiles, rows);
  assert.deepEqual(entries.map(entry => entry.songCount), [3, 1, 0]);
  assert.ok(entries.every(entry => !("id" in entry) && !("songs" in entry)));
  for (const profile of profiles) {
    const directory = entries.find(entry => entry.slug === profile.slug)!;
    const discography = buildArtistDiscography(profile, rows, profiles);
    assert.equal(directory.songCount, discography.songs.length);
    assert.deepEqual(directory.songPreview, discography.songs.map(({ mmid, songName }) => ({ mmid, songName })));
  }
  const ambiguous = buildArtistCatalogueCoverage([one, { ...two, aliases: ["Known alias"] }], rows);
  assert.equal(ambiguous[0].songCount, 2);
});

test("coverage and type filters, alternate name searches and count sorting apply globally before pagination", () => {
  const entries = buildArtistCatalogueCoverage(profiles, rows);
  assert.deepEqual(filterArtistCatalogue(entries, { ...base, q: "known alias" }).artists.map(a => a.slug), ["one"]);
  assert.deepEqual(filterArtistCatalogue(entries, { ...base, q: "မြန်မာ" }).artists.map(a => a.slug), ["one"]);
  assert.deepEqual(filterArtistCatalogue(entries, { ...base, coverage: "without-songs" }).artists.map(a => a.slug), ["three"]);
  assert.deepEqual(filterArtistCatalogue(entries, { ...base, type: "Band", coverage: "with-songs" }).artists.map(a => a.slug), ["one"]);
  const sorted = filterArtistCatalogue(entries, { ...base, sort: "songs", limit: 1, page: 2 });
  assert.deepEqual(sorted.artists.map(a => a.slug), ["two"]);
  assert.equal(sorted.totalPages, 3);
  assert.equal(sorted.totalArtists, 3);
  assert.equal(sorted.artistsWithSongs, 2);
  assert.deepEqual(sorted.types, ["Band", "Singer"]);
});

test("directory uses one bounded narrow song query and one active profile projection", async t => {
  const database = require("@/infrastructure/database/mongodb");
  const artists = require("@/modules/artists/infrastructure/artist-identity.repository");
  let profileReads = 0, songReads = 0;
  t.mock.method(database, "default", async () => {});
  t.mock.method(artists, "listArtistCatalogueProfiles", async () => { profileReads++; return profiles; });
  t.mock.method(Song as any, "find", (filter: unknown) => {
    songReads++; assert.deepEqual(filter, {});
    return {
      select(projection: string) { assert.equal(projection, "mmid songName artistName -_id"); return this; },
      limit(value: number) { assert.equal(value, 10001); return this; },
      maxTimeMS(value: number) { assert.equal(value, 10_000); return this; },
      async lean() { return rows; },
    };
  });
  const entries = await listArtistCatalogueCoverage();
  assert.equal(profileReads, 1); assert.equal(songReads, 1);
  assert.deepEqual(entries.map(entry => entry.songCount), [3,1,0]);
});
