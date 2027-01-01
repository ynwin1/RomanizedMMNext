import test from "node:test";
import assert from "node:assert/strict";
import { createNotificationRetryHandler } from "@/app/admin/requests/notification-action-handler";

const id = "507f1f77bcf86cd799439011";
const version = "failed:1:0:0";
const initial = { ok: false, message: "" };
const form = () => { const input = new FormData(); input.set("confirm", "retry"); input.set("adminId", "forged"); return input; };

test("notification retry authorizes before validating or writing", async () => {
  const denied = new Error("auth redirect");
  const action = createNotificationRetryHandler({
    authorize: async () => { throw denied; },
    retry: async () => assert.fail("unauthorized write"),
    refresh: () => assert.fail("unauthorized cache invalidation"),
  });
  await assert.rejects(action(id, version, initial, form()), error => error === denied);
});

test("notification retry requires confirmation and valid ID; actor comes only from authorization", async () => {
  let writes = 0, refreshed = 0;
  const action = createNotificationRetryHandler({
    authorize: async () => ({ userId: "actual-admin" }),
    retry: async (requestId, actor, suppliedVersion) => {
      assert.equal(requestId, id); assert.equal(actor, "actual-admin"); assert.equal(suppliedVersion, version); writes++;
      return { ok: true, message: "Sent" };
    },
    refresh: requestId => { assert.equal(requestId, id); refreshed++; },
  });
  assert.equal((await action(id, version, initial, new FormData())).ok, false);
  assert.equal((await action("bad-id", version, initial, form())).ok, false);
  assert.equal(writes, 0);
  assert.equal((await action(id, version, initial, form())).ok, true);
  assert.equal(writes, 1);
  assert.equal(refreshed, 1);
});

test("notification action returns safe failure messages and does not refresh on a failed write", async () => {
  const action = createNotificationRetryHandler({
    authorize: async () => ({ userId: "admin" }),
    retry: async () => { throw new Error("private@example.com secret provider error"); },
    refresh: () => assert.fail("unexpected refresh"),
  });
  const result = await action(id, version, initial, form());
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.message, /private@example.com|secret provider error/);
});

test("retry failure refreshes persisted status rather than displaying stale failed attempt", async () => {
  let refreshed = 0;
  const action = createNotificationRetryHandler({ authorize: async () => ({ userId: "admin" }),
    retry: async () => ({ ok: false, message: "Failed" }), refresh: () => { refreshed++; } });
  assert.equal((await action(id, version, initial, form())).ok, false);
  assert.equal(refreshed, 1);
});
