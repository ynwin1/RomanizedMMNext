import test from "node:test";
import assert from "node:assert/strict";
import type { ClientSession } from "mongoose";
import { buildArtistBackfillPlan } from "../modules/admin/application/artist-backfill";
import { commitArtistBackfill } from "../modules/admin/infrastructure/artist-backfill-transaction";
const db = require("@/infrastructure/database/catalogue-transaction") as typeof import("@/infrastructure/database/catalogue-transaction");
const artists = require("@/modules/artists/infrastructure/artist-association-repair.repository") as typeof import("@/modules/artists/infrastructure/artist-association-repair.repository");
const songs = require("@/modules/songs/infrastructure/song-artist-repair.repository") as typeof import("@/modules/songs/infrastructure/song-artist-repair.repository");

test("creates profiles and links a shared song once, preserving other credits, with atomic rollback on failure", async t => {
  const session = {} as ClientSession;
  const before = [{name: "Artist A"}, {name: "Artist B"}, {name: "Other"}];
  const selected = buildArtistBackfillPlan([], [{mmid: 1, revision: 2, artistName: before}]).candidates.filter(row => row.name !== "Other");
  const events: string[] = [];
  t.mock.method(db, "withCatalogueTransaction", async (work: (session: ClientSession) => Promise<void>) => {
    events.push("begin");
    try { await work(session); events.push("commit"); }
    catch (error) { events.push("abort"); throw error; }
  });
  t.mock.method(artists, "createBackfilledArtist", async (input: {name: string; slug: string; songs: number[]}, actor: string, actual: ClientSession) => {
    assert.equal(actual, session);
    assert.equal(actor, "admin");
    assert.deepEqual(input.songs, [1]);
    events.push(input.name);
    return input.slug === "artist-a" ? "111111111111111111111111" : "222222222222222222222222";
  });
  let fail = false;
  t.mock.method(songs, "repairSongArtistCredits", async (row: any, actor: string, actual: ClientSession) => {
    assert.equal(actor, "admin");
    assert.equal(actual, session);
    assert.equal(row.revision, 2);
    assert.deepEqual(row.before, before);
    assert.deepEqual(row.after, [
      {name: "Artist A", slug: "artist-a", artistId: "111111111111111111111111"},
      {name: "Artist B", slug: "artist-b", artistId: "222222222222222222222222"},
      {name: "Other"},
    ]);
    events.push("song");
    if (fail) throw Error("stale song");
  });
  await commitArtistBackfill(selected, "admin");
  assert.deepEqual(events, ["begin", "Artist A", "Artist B", "song", "commit"]);
  events.length = 0; fail = true;
  await assert.rejects(commitArtistBackfill(selected, "admin"), /stale song/);
  assert.deepEqual(events, ["begin", "Artist A", "Artist B", "song", "abort"]);
});
