import test from "node:test";
import assert from "node:assert/strict";
import { buildArtistMergePlan, applyArtistMerge } from "../modules/admin/application/artist-merge-plan";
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
  assert.deepEqual(plan.targetSongs, [1, 2]);
  assert.ok(plan.warnings.some(warning => warning.includes("source-only reverse")));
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

test("merge blocks archived identities, redirect chains, conflicting IDs, and unknown credited spellings", () => {
  const source = profile("507f191e810c19729de860ec", "Old", "old"), target = profile("507f191e810c19729de860ed", "Keep", "keep");
  assert.ok(buildArtistMergePlan(source, target, [], true).blockers.length);
  assert.ok(buildArtistMergePlan({ ...source, mergedInto: { artistId: target.id, slug: target.slug, mergedAt: new Date() } }, target, []).blockers.length);
  assert.ok(buildArtistMergePlan(source, target, [{ mmid: 1, artistName: [{ name: "Old", artistId: source.id }] }]).blockers.length);
  assert.ok(buildArtistMergePlan(source, target, [{ mmid: 2, artistName: [{ name: "Unverified", slug: "old" }] }]).blockers.length);
  assert.ok(buildArtistMergePlan(source, target, Array.from({length: 51}, (_, i) => ({
    mmid: i + 1, artistName: [{ name: "Old", slug: "old" }],
  }))).blockers.length);
  const initial = buildArtistMergePlan(source, target, [{ mmid: 1, revision: 1, artistName: [{ name: "Old", slug: "old" }] }]);
  const revised = buildArtistMergePlan(source, target, [{ mmid: 1, revision: 2, artistName: [{ name: "Old", slug: "old" }] }]);
  assert.notEqual(initial.fingerprint, revised.fingerprint);
  assert.deepEqual(initial.changes[0].after, [{ name: "Old", slug: "keep", artistId: target.id }]);
});

test("apply requires administrator, explicit confirmation and fresh preview; only the reviewed plan commits", async () => {
  const source = profile("507f191e810c19729de860ec", "Old", "old"), target = profile("507f191e810c19729de860ed", "Keep", "keep");
  const plan = buildArtistMergePlan(source, target, []);
  const input = { source: "old", target: "keep", fingerprint: plan.fingerprint, confirmed: true };
  let reads = 0, writes = 0;
  const deps = {
    authorize: async () => ({ userId: "admin" }),
    preview: async () => { reads++; return plan; },
    commit: async (selected: typeof plan, actor: string) => { assert.equal(selected.fingerprint, plan.fingerprint); assert.equal(actor, "admin"); writes++; },
  };
  await assert.rejects(() => applyArtistMerge({ ...deps, authorize: async () => { throw new Error("denied"); } }, input), /denied/);
  assert.equal(reads, 0);
  assert.equal((await applyArtistMerge(deps, { ...input, confirmed: false })).merged, false);
  assert.equal((await applyArtistMerge(deps, { ...input, fingerprint: "f".repeat(64) })).merged, false);
  assert.equal(writes, 0);
  assert.equal((await applyArtistMerge(deps, input)).merged, true);
  assert.equal(writes, 1);
});
