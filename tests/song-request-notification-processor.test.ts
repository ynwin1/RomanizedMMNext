import test from "node:test";
import assert from "node:assert/strict";
import { EmailSendError, type EmailSendInput } from "@/shared/email";
import { NotFoundError } from "@/shared/errors/not-found.error";
import { SongRequestNotificationProcessor, NOTIFICATION_LEASE_MS, NOTIFICATION_RETRY_WINDOW_MS, NOTIFICATION_MAX_ATTEMPTS } from "@/modules/requests/application/song-request-notification.processor";
import type { NotificationAttempt, NotificationClaim, NotificationResolution, SongRequestNotificationRepository } from "@/modules/requests/application/song-request-notification.repository";
import type { SongRequestFulfillmentNotification } from "@/modules/requests/domain/song-request.types";

const epoch = new Date("2026-12-31T00:00:00Z");
const id = "507f1f77bcf86cd799439011";
const song = { mmid: 17, songName: "Song", artistName: [{ name: "Artist" }] };
const providerMessageId = "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794";

class Store implements SongRequestNotificationRepository {
  notification: SongRequestFulfillmentNotification = { status: "pending", queuedAt: epoch, eventDelivery: true };
  email = "listener@example.com";
  mmid = 17;
  completed = true;
  crashOnResolve = false;
  beginMiss = false;
  events: string[] = [];

  async getProviderPauseUntil(now: Date) {
    const until = this.notification.providerPauseUntil;
    return until && until > now ? until : null;
  }
  async claimNext(now: Date, start: Date, token: string, expires: Date): Promise<NotificationClaim | null> {
    const n = this.notification;
    if (!this.completed || n.queuedAt < start || n.queuedAt > now ||
        !(n.status === "pending" || n.status === "retry_wait" && n.nextAttemptAt! <= now || n.status === "sending" && n.leaseExpiresAt! <= now)) return null;
    this.notification = { ...n, status: "sending", leaseToken: token, leaseExpiresAt: expires, attempts: (n.attempts ?? 0) + 1 };
    this.events.push("claim");
    return { id, notifyEmail: this.email, fulfilledSongMmid: this.mmid, notification: { ...this.notification }, leaseToken: token };
  }
  async claimRequest(requestId: string, now: Date, token: string, expires: Date) {
    if (requestId !== id || this.notification.eventDelivery !== true || this.notification.status !== "pending" || this.notification.attempts !== undefined ||
      this.notification.deliveryGeneration !== undefined || this.notification.mayHaveSent !== undefined) return null;
    return this.claimNext(now, new Date(0), token, expires);
  }
  async beginAttempt(claim: NotificationClaim, attempt: NotificationAttempt) {
    if (this.beginMiss || this.notification.leaseToken !== claim.leaseToken || !this.completed || this.email !== claim.notifyEmail || this.mmid !== claim.fulfilledSongMmid || this.notification.leaseExpiresAt! <= attempt.at) return false;
    this.notification = { ...this.notification, firstAttemptAt: attempt.firstAttemptAt, lastAttemptAt: attempt.at, payloadFingerprint: attempt.payloadFingerprint, leaseExpiresAt: attempt.leaseExpiresAt, mayHaveSent: true };
    this.events.push("journal");
    return true;
  }
  async resolve(claim: NotificationClaim, resolution: NotificationResolution) {
    if (this.crashOnResolve) throw new Error("simulated process death after provider call");
    if (this.notification.leaseToken !== claim.leaseToken) return false;
    const n = { ...this.notification, status: resolution.status, leaseToken: undefined, leaseExpiresAt: undefined, nextAttemptAt: undefined, failureKind: undefined, providerPauseUntil: undefined } as SongRequestFulfillmentNotification;
    if (resolution.status === "sent") {
      n.providerMessageId = resolution.providerMessageId; n.sentAt = resolution.at; n.mayHaveSent = false;
    } else {
      n.failureKind = resolution.failureKind; n.mayHaveSent = resolution.mayHaveSent; n.providerPauseUntil = resolution.providerPauseUntil;
      if (resolution.status === "retry_wait") n.nextAttemptAt = resolution.nextAttemptAt;
      else n.finishedAt = resolution.at;
    }
    this.notification = n;
    this.events.push(resolution.status);
    return true;
  }
}

function fixture() {
  const store = new Store();
  let time = epoch.getTime(), nextToken = 0;
  const inputs: EmailSendInput[] = [];
  let result: () => Promise<{ providerMessageId: string }> = async () => ({ providerMessageId });
  let source = async (_mmid: number) => song;
  let providerIdentity = "provider-config-digest";
  const processor = () => new SongRequestNotificationProcessor({
    store,
    getPublishedSong: mmid => source(mmid),
    transport: { send: async input => {
      assert.equal(store.notification.mayHaveSent, true, "journal before external call");
      assert.match(store.notification.payloadFingerprint ?? "", /^[a-f0-9]{64}$/);
      store.events.push("send");
      inputs.push(input);
      return result();
    } },
    providerIdentity,
    now: () => new Date(time),
    token: () => "lease-" + ++nextToken,
  });
  return { store, inputs, processor, run: () => processor().runBatch(epoch),
    advance: (ms: number) => { time += ms; },
    setResult: (fn: typeof result) => { result = fn; },
    setSource: (fn: typeof source) => { source = fn; },
    rotateProvider: () => { providerIdentity = "new-provider-config-digest"; },
  };
}

test("queue records the send marker before provider and saves acceptance exactly once", async () => {
  const f = fixture();
  const summary = await f.run();
  assert.equal(summary.sent, 1);
  assert.deepEqual(f.store.events, ["claim", "journal", "send", "sent"]);
  assert.equal(f.store.notification.providerMessageId, providerMessageId);
  assert.equal(f.inputs[0].idempotencyKey, "song-request-fulfilled/" + id);
  assert.equal(f.inputs[0].to, f.store.email);
  assert.equal((await f.run()).claimed, 0);
  assert.equal(f.inputs.length, 1);
});

test("parallel workers cannot both hold the same request lease", async () => {
  const f = fixture();
  const [a, b] = await Promise.all([f.run(), f.run()]);
  assert.equal(a.sent + b.sent, 1);
  assert.equal(f.inputs.length, 1);
});

test("rate limit persists a retry and provider-wide pause, then retries identical payload", async () => {
  const f = fixture();
  f.setResult(async () => { throw new EmailSendError("rate_limited", 429, 90_000); });
  const first = await f.run();
  assert.equal(first.retry_wait, 1);
  assert.equal(first.paused, true);
  assert.equal(f.store.notification.mayHaveSent, false);
  assert.equal(f.store.notification.nextAttemptAt!.getTime(), epoch.getTime() + 90_000);
  assert.equal((await f.run()).claimed, 0);
  f.advance(90_000);
  f.setResult(async () => ({ providerMessageId }));
  assert.equal((await f.run()).sent, 1);
  assert.deepEqual(f.inputs[0], f.inputs[1]);
});

test("configuration and quota errors pause subsequent batches without an uncontrolled retry loop", async () => {
  for (const kind of ["configuration", "quota_exceeded"] as const) {
    const f = fixture();
    f.setResult(async () => { throw new EmailSendError(kind); });
    assert.equal((await f.run()).retry_wait, 1);
    assert.equal((await f.run()).paused, true);
    assert.equal(f.inputs.length, 1);
    assert.ok(f.store.notification.providerPauseUntil!.getTime() - epoch.getTime() >= 60 * 60_000);
  }
});

test("a provider acceptance followed by a failed DB write recovers with the same payload/key", async () => {
  const f = fixture();
  f.store.crashOnResolve = true;
  await assert.rejects(f.run(), /simulated process death/);
  assert.equal(f.store.notification.status, "sending");
  assert.equal(f.store.notification.mayHaveSent, true);
  assert.equal((await f.run()).claimed, 0);
  f.advance(NOTIFICATION_LEASE_MS);
  f.store.crashOnResolve = false;
  assert.equal((await f.run()).sent, 1);
  assert.deepEqual(f.inputs[0], f.inputs[1]);
});

test("a crash before journaling can reclaim the expired lease without treating it as an attempted delivery", async () => {
  const f = fixture();
  await f.store.claimNext(epoch, epoch, "old", new Date(epoch.getTime() + NOTIFICATION_LEASE_MS));
  f.advance(NOTIFICATION_LEASE_MS);
  assert.equal((await f.run()).sent, 1);
  assert.equal(f.inputs.length, 1);
});

test("an ambiguous send remains uncertain even after a later definitive rejection", async () => {
  const f = fixture();
  f.setResult(async () => { throw new EmailSendError("ambiguous"); });
  assert.equal((await f.run()).retry_wait, 1);
  f.advance(60_000);
  f.setResult(async () => { throw new EmailSendError("rejected", 422); });
  assert.equal((await f.run()).uncertain, 1);
  assert.equal(f.store.notification.mayHaveSent, true);
});

test("a lost send acknowledgement is never retried past the idempotency safety window", async () => {
  const f = fixture();
  f.store.crashOnResolve = true;
  await assert.rejects(f.run());
  f.advance(NOTIFICATION_RETRY_WINDOW_MS);
  f.store.crashOnResolve = false;
  assert.equal((await f.run()).uncertain, 1);
  assert.equal(f.store.notification.failureKind, "retry_window_expired");
  assert.equal(f.inputs.length, 1);
});

test("recipient, song, or provider changes after an ambiguous attempt never send a changed payload", async () => {
  for (const change of ["recipient", "song", "provider"] as const) {
    const f = fixture();
    f.setResult(async () => { throw new EmailSendError("ambiguous"); });
    await f.run();
    f.advance(60_000);
    if (change === "recipient") f.store.email = "other@example.com";
    if (change === "song") f.setSource(async () => ({ ...song, songName: "Changed" }));
    if (change === "provider") f.rotateProvider();
    assert.equal((await f.run()).uncertain, 1);
    assert.equal(f.store.notification.failureKind, "payload_changed");
    assert.equal(f.inputs.length, 1);
  }
});

test("definitive rejection fails, key conflict is uncertain, and neither automatically retries", async () => {
  for (const kind of ["rejected", "idempotency_conflict"] as const) {
    const f = fixture();
    f.setResult(async () => { throw new EmailSendError(kind); });
    const result = await f.run();
    assert.equal(kind === "rejected" ? result.failed : result.uncertain, 1);
    assert.equal((await f.run()).claimed, 0);
  }
});

test("preflight failures, invalid addresses, deleted songs and request status changes never send", async () => {
  const f = fixture();
  f.store.email = "Not Provided";
  assert.equal((await f.run()).skipped, 1);
  const missing = fixture();
  missing.setSource(async () => { throw new NotFoundError("Song missing"); });
  assert.equal((await missing.run()).skipped, 1);
  const db = fixture();
  db.setSource(async () => { throw new Error("database unavailable"); });
  assert.equal((await db.run()).retry_wait, 1);
  const reopened = fixture();
  reopened.store.completed = false;
  assert.equal((await reopened.run()).claimed, 0);
  const changed = fixture();
  changed.store.beginMiss = true;
  assert.equal((await changed.run()).lost_claim, 1);
  for (const row of [f, missing, db, reopened, changed]) assert.equal(row.inputs.length, 0);
});

test("activation cutoff never selects historical pending notifications", async () => {
  const f = fixture();
  f.advance(1000);
  assert.equal((await f.processor().runBatch(new Date(epoch.getTime() + 1))).claimed, 0);
  assert.equal(f.inputs.length, 0);
});

test("processing attempts are capped, even if repeated network errors are ambiguous", async () => {
  const f = fixture();
  f.setResult(async () => { throw new EmailSendError("ambiguous"); });
  for (let i = 0; i < NOTIFICATION_MAX_ATTEMPTS; i++) {
    const result = await f.run();
    if (i < NOTIFICATION_MAX_ATTEMPTS - 1) {
      assert.equal(result.retry_wait, 1);
      f.advance(f.store.notification.nextAttemptAt!.getTime() - (f.store.notification.lastAttemptAt?.getTime() ?? epoch.getTime()));
    } else assert.equal(result.uncertain, 1);
  }
  assert.equal(f.inputs.length, NOTIFICATION_MAX_ATTEMPTS);
  assert.equal((await f.run()).claimed, 0);
});

test("late resolution from a replaced lease cannot overwrite a newer claim", async () => {
  const store = new Store();
  const old = (await store.claimNext(epoch, epoch, "old", new Date(epoch.getTime() + 1)))!;
  const next = (await store.claimNext(new Date(epoch.getTime() + 1), epoch, "new", new Date(epoch.getTime() + 1000)))!;
  assert.equal(await store.resolve(old, { status: "sent", at: epoch, providerMessageId }), false);
  assert.equal(store.notification.leaseToken, "new");
  assert.equal(await store.resolve(next, { status: "sent", at: epoch, providerMessageId }), true);
});

test("one audited retry extends the lifetime claim budget by at most one", async () => {
  const f = fixture();
  f.store.notification = { ...f.store.notification, attempts: NOTIFICATION_MAX_ATTEMPTS, manualRetryAt: epoch, manualRetryBy: "admin" };
  f.setResult(async () => { throw new EmailSendError("configuration"); });
  assert.equal((await f.run()).failed, 1);
  assert.equal(f.inputs.length, 1);
  assert.equal(f.store.notification.attempts, NOTIFICATION_MAX_ATTEMPTS + 1);
  assert.equal((await f.run()).claimed, 0);
  const exhausted = fixture();
  exhausted.store.notification = { ...exhausted.store.notification, attempts: NOTIFICATION_MAX_ATTEMPTS };
  assert.equal((await exhausted.run()).failed, 1);
  assert.equal(exhausted.inputs.length, 0);
});

test("manual requeue preserves original send key and fingerprint; changed provider still blocks delivery", async () => {
  for (const changed of [false, true]) {
    const f = fixture();
    f.setResult(async () => { throw new EmailSendError("rejected"); });
    assert.equal((await f.run()).failed, 1);
    f.store.notification = { ...f.store.notification, status: "pending", manualRetryAt: epoch, manualRetryBy: "admin" };
    if (changed) f.rotateProvider();
    f.setResult(async () => ({ providerMessageId }));
    const result = await f.run();
    assert.equal(result[changed ? "failed" : "sent"], 1);
    if (changed) {
      assert.equal(f.inputs.length, 1);
      assert.equal(f.store.notification.failureKind, "payload_changed");
    } else assert.deepEqual(f.inputs[0], f.inputs[1]);
  }
});

test("publication event claims only the target, sends immediately and cannot send again", async () => {
  const f = fixture();
  assert.equal(await f.processor().runRequest("other"), "not_eligible");
  f.store.notification.eventDelivery = undefined;
  assert.equal(await f.processor().runRequest(id), "not_eligible");
  f.store.notification.eventDelivery = true;
  assert.equal(f.inputs.length, 0);
  const [a,b] = await Promise.all([f.processor().runRequest(id), f.processor().runRequest(id)]);
  assert.deepEqual([a,b].sort(), ["not_eligible","sent"]);
  assert.equal(f.inputs.length, 1);
  assert.equal(await f.processor().runRequest(id), "not_eligible");
});

test("event-driven attempts record definitive failures immediately; ambiguous failures have no resend", async () => {
  for (const kind of ["configuration", "quota_exceeded", "rate_limited", "rejected", "ambiguous", "idempotency_conflict"] as const) {
    const f = fixture();
    f.setResult(async () => { throw new EmailSendError(kind); });
    const expected = kind === "ambiguous" || kind === "idempotency_conflict" ? "uncertain" : "failed";
    assert.equal(await f.processor().runRequest(id), expected);
    assert.equal(f.store.notification.status, expected);
    assert.equal(f.store.notification.nextAttemptAt, undefined);
    assert.equal(f.inputs.length, 1);
    assert.equal(await f.processor().runRequest(id), "not_eligible");
  }
});

test("an explicit new manual generation can deliver a known rejection after the original key window", async () => {
  const f = fixture();
  f.setResult(async () => { throw new EmailSendError("configuration"); });
  assert.equal(await f.processor().runRequest(id), "failed");
  f.advance(NOTIFICATION_RETRY_WINDOW_MS + 1);
  f.rotateProvider();
  // Mirrors the atomic manual claim: prior confirmed rejection, new generation,
  // fresh fingerprint, original queuedAt retained and lifetime attempts incremented.
  const when = new Date(epoch.getTime() + NOTIFICATION_RETRY_WINDOW_MS + 1);
  f.store.notification = { status: "sending", queuedAt: epoch, attempts: 2,
    deliveryGeneration: 1, mayHaveSent: false, manualRetryAt: when, manualRetryBy: "admin",
    leaseToken: "manual", leaseExpiresAt: new Date(when.getTime() + NOTIFICATION_LEASE_MS) };
  f.setResult(async () => ({ providerMessageId }));
  assert.equal(await f.processor().runClaim({ id, notifyEmail: f.store.email, fulfilledSongMmid: 17,
    notification: { ...f.store.notification }, leaseToken: "manual" }), "sent");
  assert.equal(f.inputs[1].idempotencyKey, f.inputs[0].idempotencyKey + "/manual-1");
  assert.equal(f.store.notification.attempts, 2);
});

test("direct send during provider pause records failure without contacting provider", async () => {
  const f = fixture();
  f.store.notification.providerPauseUntil = new Date(epoch.getTime() + 60_000);
  assert.equal(await f.processor().runRequest(id), "failed");
  assert.equal(f.store.notification.failureKind, "provider_paused");
  assert.equal(f.inputs.length, 0);
});
