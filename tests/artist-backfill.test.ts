import test from "node:test";
import assert from "node:assert/strict";
import { applyArtistBackfill, buildArtistBackfillPlan, loadArtistBackfill } from "../modules/admin/application/artist-backfill";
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
  const created: Array<{ name: string; slug: string; actor: string }> = [];
  let reads = 0;
  return {
    created,
    reads: () => reads,
    deps: {
      authorize: async () => ({ userId: "admin-1" }),
      listArtists: async () => { reads++; return artists; },
      listSongs: async () => { reads++; return songs; },
      create: async (input: { name: string; slug: string }, actor: string) => { created.push({ ...input, actor }); artists.push(artist(String(artists.length + 1), input.name, input.slug)); },
      logFailure: () => {},
    },
  };
}

test("preview requires auth and does not write artists", async () => {
  const d = dependencies([], [song(1, "New Artist")]);
  await assert.rejects(loadArtistBackfill({ ...d.deps, authorize: async () => { throw Error("denied"); } }), /denied/);
  assert.equal(d.reads(), 0);
  const plan = await loadArtistBackfill(d.deps);
  assert.equal(plan.candidates.length, 1);
  assert.deepEqual(d.created, []);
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

test("only explicitly selected current profiles are created, with actor and no invented metadata; retries are stale", async () => {
  const songs = [song(1, "New Artist"), song(2, "Not Selected"), song(3, "A & B")];
  const d = dependencies([], songs);
  const candidates = buildArtistBackfillPlan([], songs).candidates;
  const selected = [candidates.find(c => c.name === "New Artist")!.key, candidates.find(c => c.name === "A & B")!.key];
  const result = await applyArtistBackfill(d.deps, { selected, confirmed: true });
  assert.deepEqual(d.created, [{ name: "New Artist", slug: "new-artist", actor: "admin-1" }]);
  assert.equal(result.skipped, 1);
  const repeated = await applyArtistBackfill(d.deps, { selected, confirmed: true });
  assert.equal(repeated.created.length, 0);
  assert.equal(repeated.skipped, 2);
});

test("changing source evidence invalidates a previously selected candidate", async () => {
  const old = [song(1, "New Artist")];
  const key = buildArtistBackfillPlan([], old).candidates[0].key;
  const d = dependencies([], [...old, song(2, "New Artist")]);
  const result = await applyArtistBackfill(d.deps, { selected: [key], confirmed: true });
  assert.equal(result.skipped, 1);
  assert.deepEqual(d.created, []);
});

test("independent batch creations report partial failure accurately without retrying writes", async () => {
  const songs = [song(1, "Artist A"), song(2, "Artist B")];
  const d = dependencies([], songs);
  const keys = buildArtistBackfillPlan([], songs).candidates.map(c => c.key);
  const result = await applyArtistBackfill({
    ...d.deps,
    create: async (input, actor) => {
      if (input.name === "Artist A") throw Error("duplicate");
      return d.deps.create(input, actor);
    },
  }, { selected: keys, confirmed: true });
  assert.equal(result.failed, 1);
  assert.equal(result.created.length, 1);
  assert.deepEqual(d.created.map(c => c.name), ["Artist B"]);
});
