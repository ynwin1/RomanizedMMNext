import test from "node:test";
import assert from "node:assert/strict";
import SongRequest from "@/modules/requests/infrastructure/song-request.model";
import { MongoSongRequestRepository } from "@/modules/requests/infrastructure/song-request.repository";

const database = require("@/infrastructure/database/mongodb") as typeof import("@/infrastructure/database/mongodb");
const id = "507f1f77bcf86cd799439011";
type WriteModel = {
  findById: (id: string) => { lean: () => Promise<any> };
  findOne: (filter: unknown) => { select: (fields: string) => { lean: () => Promise<any> } };
  updateOne: (filter: unknown, update: unknown, options: unknown) => Promise<{ modifiedCount: number }>;
  findOneAndUpdate: (filter: unknown, update: unknown, options: unknown) => { lean: () => Promise<any> };
};
const model = SongRequest as unknown as WriteModel;

test("request detail maps legacy statuses and revision zero", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findById", () => ({ lean: async () => ({ _id: id, songName: "Song", artist: "Artist", status: "added" }) }));
  const detail = await new MongoSongRequestRepository().findAdminDetail(id);
  assert.equal(detail?.status, "completed");
  assert.equal(detail?.revision, 0);
});

test("request status update is atomic, validates, increments revision and never upserts", async t => {
  t.mock.method(database, "default", async () => {});
  let filter: unknown, update: unknown, options: unknown;
  t.mock.method(model, "findOneAndUpdate", (f: unknown, u: unknown, o: unknown) => {
    filter=f; update=u; options=o;
    return { lean: async () => ({ _id: id, songName: "Song", artist: "Artist", status: "reviewing" }) };
  });
  const repo = new MongoSongRequestRepository();
  await repo.updateStatus(id, 2, "reviewing", "admin-1");
  assert.deepEqual(filter, { _id: id, __v: 2 });
  assert.deepEqual(update, { $set: { status: "reviewing", updatedBy: "admin-1" }, $inc: { __v: 1 } });
  assert.deepEqual(options, { new: true, runValidators: true, upsert: false });

  await repo.updateStatus(id, 0, "completed");
  assert.deepEqual(filter, { _id: id, $or: [{ __v: 0 }, { __v: { $exists: false } }] });
});

test("request status update returns null on optimistic miss", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOneAndUpdate", () => ({ lean: async () => null }));
  assert.equal(await new MongoSongRequestRepository().updateStatus(id, 1, "rejected"), null);
});


const eligible = {
  _id: id,
  status: "accepted",
  fulfilledSongMmid: { $exists: false },
  fulfillmentNotification: { $exists: false },
};

test("fulfillment atomically completes the request, links the published song and queues one notification", async t => {
  t.mock.method(database, "default", async () => {});
  const email = "listener@example.com";
  const read = t.mock.method(model, "findOne", (filter: unknown) => {
    assert.deepEqual(filter, eligible);
    return { select: (fields: string) => {
      assert.equal(fields, "notifyEmail");
      return { lean: async () => ({ notifyEmail: email }) };
    } };
  });
  let set: any;
  const write = t.mock.method(model, "updateOne", (filter: unknown, update: any, options: unknown) => {
    assert.deepEqual(filter, { ...eligible, notifyEmail: email });
    assert.deepEqual(options, { runValidators: true, upsert: false });
    assert.deepEqual(update.$inc, { __v: 1 });
    set = update.$set;
    return Promise.resolve({ modifiedCount: 1 });
  });
  const before = Date.now();
  assert.equal(await new MongoSongRequestRepository().fulfillAccepted(id, 17, "admin-1"), true);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(write.mock.callCount(), 1);
  assert.equal(set.fulfillmentNotification.status, "pending");
  assert.ok(set.fulfillmentNotification.queuedAt instanceof Date);
  assert.ok(set.fulfillmentNotification.queuedAt.getTime() >= before);
  assert.deepEqual(set, {
    status: "completed", fulfilledSongMmid: 17, updatedBy: "admin-1",
    fulfillmentNotification: { status: "pending", queuedAt: set.fulfillmentNotification.queuedAt, eventDelivery: true },
  });
  assert.ok(!JSON.stringify(set).includes(email), "the address is not duplicated in the outbox");
});

for (const email of [undefined, null, "", "Not Provided", "broken-email"]) {
  test(`fulfillment still completes without queuing for absent/invalid email (${String(email)})`, async t => {
    t.mock.method(database, "default", async () => {});
    t.mock.method(model, "findOne", () => ({ select: () => ({ lean: async () => ({ notifyEmail: email }) }) }));
    const write = t.mock.method(model, "updateOne", (filter: unknown, update: unknown) => {
      assert.deepEqual(filter, { ...eligible, notifyEmail: email ?? null });
      assert.deepEqual(update, { $set: { status: "completed", fulfilledSongMmid: 17, updatedBy: "admin-1" }, $inc: { __v: 1 } });
      return Promise.resolve({ modifiedCount: 1 });
    });
    assert.equal(await new MongoSongRequestRepository().fulfillAccepted(id, 17, "admin-1"), true);
    assert.equal(write.mock.callCount(), 1);
  });
}

test("completed or otherwise ineligible requests never get a new notification", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOne", (filter: unknown) => {
    assert.deepEqual(filter, eligible);
    return { select: () => ({ lean: async () => null }) };
  });
  const write = t.mock.method(model, "updateOne", async () => { throw new Error("unexpected write"); });
  assert.equal(await new MongoSongRequestRepository().fulfillAccepted(id, 17, "admin-1"), false);
  assert.equal(write.mock.callCount(), 0);
});

test("a concurrent fulfillment or recipient change cannot overwrite the notification", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOne", () => ({ select: () => ({ lean: async () => ({ notifyEmail: "listener@example.com" }) }) }));
  let completed = false;
  t.mock.method(model, "updateOne", async (filter: unknown) => {
    assert.deepEqual(filter, { ...eligible, notifyEmail: "listener@example.com" });
    if (completed) return { modifiedCount: 0 };
    completed = true;
    return { modifiedCount: 1 };
  });
  const repo = new MongoSongRequestRepository();
  const results = await Promise.all([repo.fulfillAccepted(id, 17, "admin-1"), repo.fulfillAccepted(id, 18, "admin-2")]);
  assert.deepEqual(results.sort(), [false, true]);
});

test("ordinary status-only completion does not queue an email or imply a linked song", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOneAndUpdate", (_filter: unknown, update: unknown) => {
    assert.deepEqual(update, { $set: { status: "completed", updatedBy: "admin-1" }, $inc: { __v: 1 } });
    return { lean: async () => ({ _id: id, status: "completed", songName: "Song", artist: "Artist" }) };
  });
  await new MongoSongRequestRepository().updateStatus(id, 2, "completed", "admin-1");
});

test("the outbox is optional and requires valid status and queue timestamp", () => {
  const request = new SongRequest({ songName: "Song", artist: "Artist" });
  assert.equal(request.fulfillmentNotification, undefined);
  assert.equal(request.validateSync(), undefined);
  const queued = new SongRequest({ songName: "Song", artist: "Artist", fulfillmentNotification: { status: "pending", queuedAt: new Date() } });
  assert.equal(queued.validateSync(), undefined);
  const invalid = new SongRequest({ songName: "Song", artist: "Artist", fulfillmentNotification: { status: "invalid", queuedAt: new Date() } });
  assert.ok(invalid.validateSync());
});
