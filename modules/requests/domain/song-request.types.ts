export type SongRequestStatus = "pending" | "reviewing" | "accepted" | "rejected" | "completed";
export type StoredSongRequestStatus = SongRequestStatus | "added";

// Internal outbox metadata, stored on the request so queuing is atomic with fulfillment.
// The existing notifyEmail and fulfilledSongMmid are the recipient/song references.
export interface SongRequestFulfillmentNotification {
  status: "pending";
  queuedAt: Date;
}

export interface SongRequestEntity {
  id: string;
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
}

export type CreateSongRequestInput = Omit<
  SongRequestEntity,
  "id" | "createdAt" | "updatedAt" | "updatedBy" | "status" | "fulfilledSongMmid"
>;
