import test from "node:test";
import assert from "node:assert/strict";
import { buildArtistMergePlan } from "../modules/admin/application/artist-merge-plan";
import type { ArtistEditRecord } from "../modules/artists/application/artist.dto";

const profile = (id: string, name: string, slug: string, options: Partial<ArtistEditRecord> = {}): ArtistEditRecord => ({
  id, name, slug, revision: 0, likes: 0, songs: [], musicGenre: [], ...options,
});

test("merge preview retains target identity and preserves unrelated credits, deduplicating explicit source/target credits", () => {
  const source = profile("source", "Artist old", "old", { songs: [1, 8], nameMy: "မြန်မာ", aliases: ["Old Alias"] });
  const target = profile("target", "Artist", "artist", { songs: [2], aliases: ["Known alias"] });
  const songs = [
    { mmid: 1, songName: "One", artistName: [{ name: "Artist old", slug: "old" }, { name: "Artist", slug: "artist" }, { name: "Other", slug: "other" }, { name: "Unlinked" }] },
    { mmid: 2, songName: "Two", artistName: [{ name: "Artist", slug: "artist" }] },
    { mmid: 3, songName: "Three", artistName: [{ name: "Artist old" }] },
    { mmid: 8, songName: "Legacy reverse", artistName: [{ name: "Artist old" }] },
  ];
  const plan = buildArtistMergePlan(source, target, songs);
  assert.equal(plan.target.id, "target");
  assert.equal(plan.source.slug, "old");
  assert.deepEqual(plan.targetSongs, [1, 2, 8]);
  assert.deepEqual(plan.changes[0].after, [{ name: "Artist old", slug: "artist" }, { name: "Other", slug: "other" }, { name: "Unlinked" }]);
  assert.equal(plan.changes.length, 1);
  assert.deepEqual(plan.aliases, ["Known alias", "Artist old", "မြန်မာ", "Old Alias"]);
  assert.deepEqual(source.songs, [1, 8]);
  assert.deepEqual(target.songs, [2]);
  assert.equal(plan.blockers.length, 0);
});

test("metadata differences are visible but never silently overwritten; spelling mismatch not imported as alias", () => {
  const source = profile("source", "Old", "old", { biography: "Source only", imageLink: "https://example.com/old", likes: 5, songs: [99] });
  const target = profile("target", "Keep", "keep", { imageLink: "https://example.com/new" });
  const plan = buildArtistMergePlan(source, target, [{ mmid: 1, artistName: [{ name: "Unverified name", slug: "old" }] }]);
  assert.deepEqual(plan.metadata, [{ field: "imageLink", status: "different" }, { field: "biography", status: "source-only" }]);
  assert.ok(!plan.aliases.includes("Unverified name"));
  assert.ok(plan.warnings.some(warning => warning.includes("Unrecognized credited spellings")));
  assert.ok(plan.warnings.some(warning => warning.includes("stale")));
  assert.ok(plan.warnings.some(warning => warning.includes("likes")));
  assert.deepEqual(plan.targetSongs, [1]);
});

test("blocks malformed or repeated source song IDs, invalid identity and excessive alias lists", () => {
  const source = profile("source", "Old", "old", { aliases: Array.from({length: 50}, (_,i) => `Alias ${i}`) });
  const target = profile("target", "Keep", "keep");
  const plan = buildArtistMergePlan(source, target, [
    { mmid: "bad", artistName: [{ name: "Old", slug: "old" }] },
    { mmid: 1, artistName: [{ name: "Old", slug: "old" }, null] },
    { mmid: 2, artistName: [{ name: "Old", slug: "old" }] },
    { mmid: 2, artistName: [{ name: "Old", slug: "old" }] },
  ]);
  assert.equal(plan.blockers.length, 4);
  assert.throws(() => buildArtistMergePlan(source, source, []), /distinct/);
  assert.throws(() => buildArtistMergePlan(source, {...target, slug: "invalid slug"}, []), /distinct/);
});

test("preview fingerprint changes when profile revisions or explicit song evidence changes", () => {
  const source = profile("source", "Old", "old"), target = profile("target", "Keep", "keep");
  const song = {mmid: 1, songName: "Song", artistName: [{name: "Old", slug: "old"}]};
  const first = buildArtistMergePlan(source, target, [song]);
  assert.equal(first.fingerprint, buildArtistMergePlan(source, target, [song]).fingerprint);
  assert.notEqual(first.fingerprint, buildArtistMergePlan({...source, revision: 1}, target, [song]).fingerprint);
  assert.notEqual(first.fingerprint, buildArtistMergePlan(source, target, [{...song, artistName: [...song.artistName, { name: "Other", slug: "other" }]}]).fingerprint);
});
