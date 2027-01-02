import test from "node:test";
import assert from "node:assert/strict";
import { applyArtistBackfill, buildArtistBackfillPlan, loadArtistBackfill, type BackfillCandidate } from "../modules/admin/application/artist-backfill";
import { ARTIST_BACKFILL_BATCH_LIMIT } from "../modules/admin/application/artist-backfill.constants";
import type { AuditArtist, AuditSong } from "../modules/admin/application/artist-health";

const artist = (id: string, name: string, slug: string, aliases: string[] = []): AuditArtist => ({ id, name, slug, aliases });
const song = (mmid: number, name: string, slug?: string): AuditSong => ({ mmid, songName: `Song ${mmid}`, artistName: [{ name, ...(slug ? { slug } : {}) }] });

test("backfill proposes only unmatched name-only credits with deterministic unique suggestions", () => {
  const artists = [artist("1", "Existing", "taken", ["Alternate"])];
  const songs = [
    song(1, "New Artist"), song(2, " new  artist "), song(3, "Alternate"), song(4, "Broken", "missing"),
    song(5, "မြန်မာ"), song(6, "Taken"), song(7, "Team-X"), song(8, "Team X"),
  ];
  const plan = buildArtistBackfillPlan(artists, songs);
  assert.equal(plan.candidates.length, 5);
  assert.equal(plan.matchingProfileGroups, 1);
  assert.equal(plan.manualCreditGroups, 1);
  assert.deepEqual(plan.candidates.find(c => c.name === "New Artist")?.songs.map(s => s.mmid), [1, 2]);
  assert.equal(plan.candidates.find(c => c.name === "New Artist")?.slug, "new-artist");
  assert.match(plan.candidates.find(c => c.name === "မြန်မာ")!.slug, /^artist-[a-f0-9]{16}$/);
  assert.match(plan.candidates.find(c => c.name === "Taken")!.slug, /^taken-[a-f0-9]{16}$/);
  assert.equal(new Set(plan.candidates.map(c => c.slug)).size, 5);
  assert.deepEqual(buildArtistBackfillPlan(artists, songs), plan);
});

test("possible composite credits, malformed song IDs and excessive names require manual review", () => {
  const plan = buildArtistBackfillPlan([], [
    song(1, "A feat. B"), song(2, "A & B"), song(3, "X".repeat(501)),
    {mmid: "bad", songName: "Song", artistName: [{ name: "Broken metadata" }]},
  ]);
  assert.equal(plan.candidates.length, 4);
  assert.ok(plan.candidates.every(c => c.reason));
});

function dependencies(artists: AuditArtist[], songs: AuditSong[]) {
  const commits: Array<{ rows: BackfillCandidate[]; actor: string }> = [];
  let reads = 0;
  return {
    commits,
    reads: () => reads,
    deps: {
      authorize: async () => ({ userId: "admin-1" }),
      listArtists: async () => { reads++; return artists; },
      listSongs: async () => { reads++; return songs; },
      commit: async (rows: BackfillCandidate[], actor: string) => {
        commits.push({ rows, actor });
        for (const row of rows) artists.push(artist(String(artists.length + 1), row.name, row.slug));
      },
    },
  };
}

test("preview requires auth and does not write artists", async () => {
  const d = dependencies([], [song(1, "New Artist")]);
  await assert.rejects(loadArtistBackfill({ ...d.deps, authorize: async () => { throw Error("denied"); } }), /denied/);
  assert.equal(d.reads(), 0);
  const plan = await loadArtistBackfill(d.deps);
  assert.equal(plan.candidates.length, 1);
  assert.deepEqual(d.commits, []);
});

test("apply requires authorization, confirmation, valid unique keys, and bounded selections", async () => {
  const d = dependencies([], [song(1, "New Artist")]);
  const key = buildArtistBackfillPlan([], [song(1, "New Artist")]).candidates[0].key;
  await assert.rejects(applyArtistBackfill({ ...d.deps, authorize: async () => { throw Error("denied"); } }, { selected: [key], confirmed: true }), /denied/);
  for (const input of [
    { selected: [key], confirmed: false }, { selected: [key, key], confirmed: true }, { selected: ["bogus"], confirmed: true },
    { selected: Array.from({ length: ARTIST_BACKFILL_BATCH_LIMIT + 1 }, (_, i) => i.toString(16).padStart(64, "0")), confirmed: true },
  ]) assert.equal((await applyArtistBackfill(d.deps, input)).created.length, 0);
  assert.equal(d.reads(), 0);
});

test("creates and links only reviewed artists, and retries are stale", async () => {
  const songs = [song(1, "New Artist"), song(2, "Not Selected"), song(3, "A & B")];
  const d = dependencies([], songs);
  const plan = buildArtistBackfillPlan([], songs);
  const selected = [plan.candidates.find(c => c.name === "New Artist")!.key];
  const result = await applyArtistBackfill(d.deps, { selected, confirmed: true });
  assert.deepEqual(result.created, [{ name: "New Artist", slug: "new-artist" }]);
  assert.equal(result.linkedSongs, 1);
  assert.equal(d.commits.length, 1);
  assert.equal(d.commits[0].actor, "admin-1");
  assert.deepEqual(d.commits[0].rows[0].links, [{mmid: 1, revision: 0, before: [{name: "New Artist"}], index: 0}]);
  assert.equal((await applyArtistBackfill(d.deps, { selected, confirmed: true })).created.length, 0);
  assert.equal(d.commits.length, 1);
});

test("mixed safe and manual selections do not create any profiles", async () => {
  const songs = [song(1, "Artist A"), song(2, "A & B")];
  const d = dependencies([], songs);
  const selected = buildArtistBackfillPlan([], songs).candidates.map(c => c.key);
  assert.equal((await applyArtistBackfill(d.deps, { selected, confirmed: true })).created.length, 0);
  assert.deepEqual(d.commits, []);
});

test("changing source song revision or evidence invalidates a selection", async () => {
  const old = [song(1, "New Artist")];
  const selected = [buildArtistBackfillPlan([], old).candidates[0].key];
  for (const songs of [[...old, song(2, "New Artist")], [{...old[0], revision: 1}]]) {
    const d = dependencies([], songs);
    assert.equal((await applyArtistBackfill(d.deps, { selected, confirmed: true })).created.length, 0);
    assert.deepEqual(d.commits, []);
  }
});

test("duplicate credit and conflicting identity evidence need manual review", () => {
  const plan = buildArtistBackfillPlan([], [
    {mmid: 1, songName: "Duplicate", artistName: [{name: "Artist A"}, {name: "Artist A"}]},
    song(2, "Artist B"), song(3, "Artist B", "broken"),
  ]);
  assert.ok(plan.candidates.every(row => row.reason));
});

test("shared song is counted once for multiple reviewed artist profiles", async () => {
  const songs = [{mmid: 1, songName: "Duet", artistName: [{name: "Artist A"}, {name: "Artist B"}]}];
  const d = dependencies([], songs);
  const selected = buildArtistBackfillPlan([], songs).candidates.map(c => c.key);
  const result = await applyArtistBackfill(d.deps, { selected, confirmed: true });
  assert.equal(result.created.length, 2);
  assert.equal(result.linkedSongs, 1);
  assert.equal(d.commits.length, 1);
  assert.deepEqual(d.commits[0].rows.map(row => row.links[0].index), [0, 1]);
});
