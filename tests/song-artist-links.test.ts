import test from "node:test";
import assert from "node:assert/strict";
import type { ClientSession } from "mongoose";
import { planArtistSongLinks } from "@/modules/songs/application/song-artist-links";
import { MongoCanonicalSongRepository } from "@/modules/songs/infrastructure/canonical-song.repository";
import { MongoSongRepository } from "@/modules/songs/infrastructure/song.repository";
import type { ArtistLinkProfile } from "@/modules/artists";
import type { SongArtist } from "@/modules/songs/domain/song.types";
import type { CreateSongInput } from "@/modules/songs/application/song.validation";

const one: ArtistLinkProfile = { id: "507f191e810c19729de860ec", name: "One", slug: "one", songs: [17], revision: 2 };
const two: ArtistLinkProfile = { id: "507f191e810c19729de860ed", name: "Two", slug: "two", songs: [], revision: 3 };
function credit(profile: ArtistLinkProfile): SongArtist {
  return { name: profile.name, slug: profile.slug, artistId: profile.id };
}
const input: CreateSongInput = {
  mmid: 17, songName: "Song", artistName: [credit(two)], genre: "Pop", about: "About",
  whenToListen: "When", lyrics: "Words", burmese: "Words", romanized: "Words", meaning: "Words", isRequested: false,
};
const session = {} as ClientSession;
const original = { id: "song", ...input, artistName: [credit(one)], revision: 4 };

test("transaction plan adds all current artists and removes only omitted, explicit coherent prior identities", () => {
  const plan = planArtistSongLinks([credit(one), { name: "Unknown", slug: "unknown" }], [credit(two)], [one, two]);
  assert.deepEqual(plan.add, [two]);
  assert.deepEqual(plan.remove, [one]);
  assert.deepEqual(plan.credits, [credit(two)]);
  assert.deepEqual(planArtistSongLinks([{ ...credit(one), slug: "wrong" }], [credit(two)], [one, two]).remove, []);
  assert.deepEqual(planArtistSongLinks([{ name: one.name, slug: one.slug }], [credit(two)], [one, two]).remove, []);
  assert.throws(() => planArtistSongLinks([], [{ name: "Two" }], [two]));
  assert.throws(() => planArtistSongLinks([], [{ ...credit(two), artistId: one.id }], [one, two]));
});

test("direct and ingestion create always use one transaction/session for song and all reverse links", async t => {
  const calls: string[] = [];
  t.mock.method(MongoSongRepository.prototype, "create", async (value: CreateSongInput, actor: string, actual: ClientSession) => {
    assert.equal(actual, session); assert.equal(actor, "admin"); calls.push("song");
    return { id: "song", ...value };
  });
  t.mock.method(MongoSongRepository.prototype, "createPublished", async (value: CreateSongInput, ingestion: string, actor: string, actual: ClientSession) => {
    assert.equal(actual, session); assert.equal(ingestion, "ingestion"); assert.equal(actor, "admin");
    calls.push("published"); return { id: "song", ...value };
  });
  const repo = new MongoCanonicalSongRepository({
    async transaction(work) { calls.push("begin"); const value = await work(session); calls.push("commit"); return value; },
    async readProfiles(ids, actual) { assert.equal(actual, session); assert.deepEqual(ids, [two.id]); calls.push("read"); return [two]; },
    async link(profile, mmid, operation, actor, actual) {
      assert.equal(profile.id, two.id); assert.equal(mmid, 17); assert.equal(actor, "admin"); assert.equal(actual, session); calls.push(operation);
    },
  });
  await repo.create(input, "admin");
  await repo.createPublished(input, "ingestion", "admin");
  assert.deepEqual(calls, ["begin", "read", "song", "add", "commit", "begin", "read", "published", "add", "commit"]);
});

test("changed credit update shares the session and aborts rather than falling back on a partial write", async t => {
  const calls: string[] = [];
  t.mock.method(MongoSongRepository.prototype, "findForEdit", async (_id: number, actual?: ClientSession) => {
    calls.push(actual === session ? "snapshot" : "load"); return original;
  });
  t.mock.method(MongoSongRepository.prototype, "update", async (_id: number, revision: number, value: CreateSongInput, _actor: string, actual: ClientSession) => {
    assert.equal(actual, session); assert.equal(revision, 4); calls.push("song"); return { id: "song", ...value };
  });
  const repo = new MongoCanonicalSongRepository({
    async transaction(work) { calls.push("begin"); try { const value = await work(session); calls.push("commit"); return value; } catch (error) { calls.push("abort"); throw error; } },
    async readProfiles(ids, actual) { assert.equal(actual, session); assert.deepEqual(ids, [one.id, two.id]); return [one, two]; },
    async link(profile, _mmid, operation, _actor, actual) {
      assert.equal(actual, session); calls.push(operation + ":" + profile.slug); if (operation === "remove") throw new Error("stale profile");
    },
  });
  await assert.rejects(() => repo.update(17, 4, input, "admin"), /stale profile/);
  assert.deepEqual(calls, ["load", "begin", "snapshot", "song", "add:two", "remove:one", "abort"]);
});

test("unchanged legacy credit edits do not touch artists and stale song revisions never write", async t => {
  const legacy = { ...original, artistName: [{ name: "Legacy" }] };
  t.mock.method(MongoSongRepository.prototype, "findForEdit", async () => legacy);
  let writes = 0;
  t.mock.method(MongoSongRepository.prototype, "update", async (_id: number, _revision: number, value: CreateSongInput, _actor: string, actual?: ClientSession) => {
    assert.equal(actual, undefined); writes++; return { id: "song", ...value };
  });
  const repo = new MongoCanonicalSongRepository({
    async transaction() { throw new Error("unexpected transaction"); },
    async readProfiles() { throw new Error("unexpected lookup"); },
    async link() { throw new Error("unexpected link"); },
  });
  assert.equal(await repo.update(17, 3, input), null);
  assert.equal(writes, 0);
  const updated = await repo.update(17, 4, { ...input, artistName: legacy.artistName });
  assert.deepEqual(updated?.artistName, legacy.artistName);
  assert.equal(writes, 1);
});
