import test from "node:test";
import assert from "node:assert/strict";
import type { ClientSession } from "mongoose";
import { buildArtistMergePlan } from "@/modules/admin/application/artist-merge-plan";
import { commitArtistMerge } from "@/modules/admin/infrastructure/artist-merge-transaction";
import { mergeArtistProfiles } from "@/modules/artists/infrastructure/artist-merge.repository";
import Artist from "@/modules/artists/infrastructure/artist.model";

const source = { id: "507f191e810c19729de860ec", name: "Old", slug: "old", songs: [17], musicGenre: [], likes: 9, revision: 2 };
const target = { id: "507f191e810c19729de860ed", name: "Keep", slug: "keep", songs: [], musicGenre: [], likes: 5, revision: 4 };
const plan = buildArtistMergePlan(source, target, [{ mmid: 17, revision: 8, artistName: [{ name: "Old", slug: "old" }] }]);
const session = {} as ClientSession;

test("merge repository only archives source and updates target aliases/references, guarding both revisions", async t => {
  const calls: Array<{ filter: any; update: any; options: any }> = [];
  const model = Artist as unknown as { exists: (filter: any) => any; updateOne: (filter: any, update: any, options: any) => any };
  t.mock.method(model, "exists", (filter: any) => { assert.deepEqual(filter, { "mergedInto.artistId": source.id }); return { session: async (actual: ClientSession) => { assert.equal(actual, session); return null; } }; });
  t.mock.method(model, "updateOne", async (filter: any, update: any, options: any) => { calls.push({ filter, update, options }); return { matchedCount: 1 }; });
  await mergeArtistProfiles(plan, "admin", session);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].filter, { _id: target.id, slug: target.slug, mergedInto: null, __v: target.revision });
  assert.deepEqual(calls[0].update, { $set: { aliases: ["Old"], songs: [17], updatedBy: "admin" }, $inc: { __v: 1 } });
  assert.deepEqual(calls[1].filter, { _id: source.id, slug: source.slug, mergedInto: null, __v: source.revision });
  assert.deepEqual(Object.keys(calls[1].update.$set).sort(), ["mergedInto", "updatedBy"]);
  assert.equal(calls[1].update.$set.mergedInto.artistId, target.id);
  assert.equal(calls[1].update.$set.mergedInto.slug, target.slug);
  assert.ok(calls[1].update.$set.mergedInto.mergedAt instanceof Date);
  assert.ok(calls.every(call => call.options.session === session && call.options.upsert === false));
  t.mock.method(model, "exists", () => ({ session: async () => ({ _id: "archive" }) }));
  await assert.rejects(() => mergeArtistProfiles(plan, "admin", session), /redirect chains/);
  assert.equal(calls.length, 2);
});

test("merge archives, target links and song rewrites run sequentially in one transaction and abort on stale song", async t => {
  const transaction = require("@/infrastructure/database/catalogue-transaction");
  const artists = require("@/modules/artists/infrastructure/artist-merge.repository");
  const songs = require("@/modules/songs/infrastructure/song-artist-repair.repository");
  const calls: string[] = [];
  t.mock.method(transaction, "withCatalogueTransaction", async (work: any) => {
    calls.push("begin"); try { const result = await work(session); calls.push("commit"); return result; }
    catch (error) { calls.push("abort"); throw error; }
  });
  t.mock.method(artists, "mergeArtistProfiles", async (value: typeof plan, actor: string, actual: ClientSession) => {
    assert.equal(value, plan); assert.equal(actor, "admin"); assert.equal(actual, session); calls.push("profiles");
  });
  t.mock.method(songs, "repairSongArtistCredits", async (row: typeof plan.changes[0], actor: string, actual: ClientSession) => {
    assert.equal(row.revision, 8); assert.equal(actor, "admin"); assert.equal(actual, session); calls.push("song"); throw new Error("stale song");
  });
  await assert.rejects(() => commitArtistMerge(plan, "admin"), /stale song/);
  assert.deepEqual(calls, ["begin", "profiles", "song", "abort"]);
});
