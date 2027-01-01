import test from "node:test";
import assert from "node:assert/strict";
import { ArtistResearchReviewService, ArtistResearchQueueSchema, prepareResearchApproval, type ArtistResearchReview } from "@/modules/artists/application/artist-research-review";
import type { ArtistResearchRecord } from "@/modules/artists/application/artist-research.service";
import { commitResearchApproval, commitResearchReview } from "@/modules/artists/infrastructure/artist-research-review.repository";
import Artist from "@/modules/artists/infrastructure/artist.model";
import Suggestion from "@/modules/artists/infrastructure/artist-research.model";

const id = "507f191e810c19729de860ec";
const artistId = "507f191e810c19729de860ed";
const candidate: ArtistResearchRecord = { id, artistId, artistSlug: "artist", artistName: "Artist", field: "socials.spotify",
  value: "https://open.spotify.com/artist/new", baseRevision: 1, status: "pending", source: { kind: "artist-response", notes: "Private message" }, createdBy: "submitter", createdAt: new Date() };
const artist = { id: artistId, slug: "artist", name: "Artist", revision: 3, socials: { spotify: "https://open.spotify.com/artist/old", facebook: "https://example.com/keep" } };
const review: ArtistResearchReview = { id, decision: "accepted", revision: 3, confirmed: true, note: "Reviewed" };

test("review requires explicit confirmation and fresh displayed revision; rejects malformed queue filters", async () => {
  let writes = 0;
  const service = new ArtistResearchReviewService(async (command, actor) => { assert.deepEqual(command, review); assert.equal(actor, "admin"); writes++; });
  for (const input of [{ ...review, confirmed: false }, { ...review, revision: undefined }, { ...review, id: "arbitrary" }, { ...review, decision: "unknown" }])
    await assert.rejects(() => service.review(input, "admin"));
  await assert.rejects(() => service.review(review, ""));
  assert.equal(writes, 0);
  await service.review(review, "admin");
  assert.equal(writes, 1);
  assert.equal(ArtistResearchQueueSchema.safeParse({ status: { $ne: null } }).success, false);
  assert.equal(ArtistResearchQueueSchema.safeParse({ slug: { $regex: ".*" } }).success, false);
});

test("approve uses currently reviewed revision instead of stale capture revision and only allowed path", () => {
  assert.deepEqual(prepareResearchApproval(candidate, artist, review),
    { field: "socials.spotify", value: candidate.value, previousValue: artist.socials.spotify });
  for (const changed of [{ ...artist, revision: 4 }, { ...artist, id }, { ...artist, slug: "other" },
    { ...artist, mergedInto: { artistId: id, slug: "target", mergedAt: new Date() } }])
    assert.throws(() => prepareResearchApproval(candidate, changed, review));
  assert.throws(() => prepareResearchApproval({ ...candidate, status: "accepted" }, artist, review));
  assert.throws(() => prepareResearchApproval({ ...candidate, field: "songs" as any, value: [1] }, artist, review));
  assert.throws(() => prepareResearchApproval({ ...candidate, value: "javascript:alert(1)" }, artist, review));
});

test("approval updates one allowed field and records prior value in same transaction", async t => {
  const session = {} as any;
  t.mock.method(Suggestion as any, "findOne", (filter: any) => {
    assert.deepEqual(filter, { _id: id, status: "pending" });
    return { session: (s: any) => { assert.equal(s, session); return { lean: async () => ({ ...candidate, _id: id }) }; } };
  });
  t.mock.method(Artist as any, "findOne", (filter: any) => {
    assert.deepEqual(filter, { _id: artistId, slug: "artist", mergedInto: null });
    return { session: (s: any) => { assert.equal(s, session); return { lean: async () => ({ ...artist, _id: artistId, __v: 3 }) }; } };
  });
  t.mock.method(Artist as any, "updateOne", async (filter: any, update: any, options: any) => {
    assert.deepEqual(filter, { _id: artistId, slug: "artist", mergedInto: null, __v: 3 });
    assert.deepEqual(update, { $set: { "socials.spotify": candidate.value, updatedBy: "admin" }, $inc: { __v: 1 } });
    assert.equal(options.session, session); return { matchedCount: 1 };
  });
  t.mock.method(Suggestion as any, "updateOne", async (filter: any, update: any, options: any) => {
    assert.deepEqual(filter, { _id: id, status: "pending" });
    assert.equal(update.$set.previousValue, artist.socials.spotify);
    assert.equal(update.$set.status, "accepted");
    assert.equal(options.session, session); return { matchedCount: 1 };
  });
  await commitResearchApproval(review, "admin", session);
  await assert.rejects(() => commitResearchApproval({ ...review, revision: 2 }, "admin", session), /changed/);
  t.mock.method(Suggestion as any, "updateOne", async () => ({ matchedCount: 0 }));
  await assert.rejects(() => commitResearchApproval(review, "admin", session), /Suggestion changed/);
});

test("rejection is compare-and-set on suggestion only and never touches artist", async t => {
  const database = require("@/infrastructure/database/mongodb");
  t.mock.method(database, "default", async () => {});
  t.mock.method(Artist as any, "updateOne", async () => { throw new Error("No artist update permitted"); });
  t.mock.method(Suggestion as any, "updateOne", async (filter: any, update: any) => {
    assert.deepEqual(filter, { _id: id, status: "pending" });
    assert.equal(update.$set.status, "rejected"); assert.equal(update.$set.reviewedBy, "admin");
    return { matchedCount: 1 };
  });
  await commitResearchReview({ ...review, decision: "rejected", revision: undefined }, "admin");
});
