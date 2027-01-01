import mongoose, { Schema, Model, models } from "mongoose";
import { FULFILLMENT_NOTIFICATION_STATUSES, type SongRequestFulfillmentNotification, type StoredSongRequestStatus } from "../domain/song-request.types";

export interface ISongRequest extends mongoose.Document {
  songName: string;
  artist: string;
  youtubeLink?: string;
  details?: string;
  notifyEmail?: string;
  requestedBy?: string;
  songStory?: string;
  createdAt?: Date;
  updatedAt?: Date;
  updatedBy?: string;
  status?: StoredSongRequestStatus;
  fulfilledSongMmid?: number;
  fulfillmentNotification?: SongRequestFulfillmentNotification;
}

const NotificationHistorySchema = new Schema({
  at: { type: Date, required: true },
  status: { type: String, enum: FULFILLMENT_NOTIFICATION_STATUSES, required: true },
  attempt: { type: Number, min: 0, required: true },
  failureKind: String,
}, { _id: false });

const FulfillmentNotificationSchema = new Schema<SongRequestFulfillmentNotification>({
  status: { type: String, enum: FULFILLMENT_NOTIFICATION_STATUSES, required: true },
  queuedAt: { type: Date, required: true },
  eventDelivery: Boolean,
  attempts: { type: Number, min: 0 },
  nextAttemptAt: Date,
  leaseToken: String,
  leaseExpiresAt: Date,
  firstAttemptAt: Date,
  lastAttemptAt: Date,
  payloadFingerprint: String,
  mayHaveSent: Boolean,
  failureKind: { type: String, enum: ["configuration", "invalid_input", "rate_limited", "quota_exceeded", "rejected", "idempotency_conflict", "ambiguous", "source_unavailable", "source_lookup", "payload_changed", "retry_window_expired", "attempts_exhausted", "provider_paused"] },
  providerPauseUntil: Date,
  providerMessageId: String,
  sentAt: Date,
  finishedAt: Date,
  deliveryGeneration: { type: Number, min: 0 },
  manualRetryAt: Date,
  manualRetryBy: String,
  history: { type: [NotificationHistorySchema], default: undefined },
}, { _id: false });

const SongRequestSchema: Schema<ISongRequest> = new Schema({
  songName: { type: String, required: true },
  artist: { type: String, required: true },
  youtubeLink: { type: String },
  details: { type: String },
  notifyEmail: { type: String },
  requestedBy: { type: String },
  songStory: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedBy: { type: String },
  status: { type: String, enum: ["pending", "reviewing", "accepted", "rejected", "completed", "added"], default: "pending" },
  fulfilledSongMmid: {type:Number,min:1},
  fulfillmentNotification: { type: FulfillmentNotificationSchema, default: undefined },
}, { timestamps: true });

// Index only requests with an outbox, not all historical requests.
SongRequestSchema.index(
  { status: 1, "fulfillmentNotification.status": 1, "fulfillmentNotification.queuedAt": 1 },
  { partialFilterExpression: { "fulfillmentNotification.status": { $exists: true } } },
);
SongRequestSchema.index({ "fulfillmentNotification.providerPauseUntil": 1 }, { sparse: true });
SongRequestSchema.index(
  { "fulfillmentNotification.queuedAt": -1, _id: -1 },
  { partialFilterExpression: { "fulfillmentNotification.status": { $exists: true } } },
);

const SongRequest: Model<ISongRequest> = models.SongRequest || mongoose.model("SongRequest", SongRequestSchema);
export default SongRequest;
