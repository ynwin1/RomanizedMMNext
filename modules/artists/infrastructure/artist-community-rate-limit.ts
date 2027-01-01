import { createHmac } from "node:crypto";
import mongoose, { Schema, type Model } from "mongoose";
import connectDB from "@/infrastructure/database/mongodb";

export const COMMUNITY_WINDOW_MS = 60 * 60 * 1000;
export const COMMUNITY_GLOBAL_LIMIT = 100;
export const COMMUNITY_ACTOR_LIMIT = 8;
export const COMMUNITY_UNKNOWN_LIMIT = 20;
interface RateBucket { _id: string; count: number; expiresAt: Date }
const schema = new Schema<RateBucket>({
  _id: { type: String, required: true }, count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true },
}, { versionKey: false, collection: "artistCommunityRateBuckets" });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const Bucket: Model<RateBucket> = mongoose.models.ArtistCommunityRateBucket || mongoose.model("ArtistCommunityRateBucket",schema);

export function communityQuotaKeys(headers: Pick<Headers,"get">, secret: string, vercel: boolean, now: number) {
  if (!secret) throw new Error("Rate limit not configured.");
  // Only use platform forwarding data when on that platform; unknown deployments
  // share a conservative bucket. Do not trust arbitrary X-Forwarded-For.
  const platformIp = vercel ? headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : undefined;
  const ip = platformIp && platformIp.length <= 64 ? platformIp : null;
  const start = Math.floor(now / COMMUNITY_WINDOW_MS) * COMMUNITY_WINDOW_MS;
  const expiresAt = new Date(start + COMMUNITY_WINDOW_MS + 60_000);
  return {
    globalKey: "global:" + start,
    actorKey: "actor:" + createHmac("sha256",secret).update(ip ?? "unknown").digest("hex") + ":" + start,
    actorLimit: ip ? COMMUNITY_ACTOR_LIMIT : COMMUNITY_UNKNOWN_LIMIT,
    expiresAt,
  };
}

export async function consumeCommunityBucket(id: string, limit: number, expiresAt: Date) {
  await connectDB();
  try {
    await Bucket.findOneAndUpdate({ _id: id, count: { $lt: limit } },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, new: true, runValidators: true });
    return true;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) return false;
    throw error;
  }
}
export async function enforceArtistCommunityQuota(headers: Pick<Headers,"get">, now = Date.now()) {
  const secret = process.env.ARTIST_COMMUNITY_RATE_LIMIT_SECRET || process.env.COVER_RATE_LIMIT_SECRET || process.env.CLERK_SECRET_KEY;
  const keys = communityQuotaKeys(headers, secret ?? "", process.env.VERCEL === "1",now);
  if (!await consumeCommunityBucket(keys.globalKey,COMMUNITY_GLOBAL_LIMIT,keys.expiresAt)) return false;
  return consumeCommunityBucket(keys.actorKey,keys.actorLimit,keys.expiresAt);
}
