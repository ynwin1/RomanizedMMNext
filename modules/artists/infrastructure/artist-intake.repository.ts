import type { ClientSession } from "mongoose";
import connectDB from "@/infrastructure/database/mongodb";
import { withCatalogueTransaction } from "@/infrastructure/database/catalogue-transaction";
import Artist from "./artist.model";
import Suggestion from "./artist-research.model";
import Invite from "./artist-intake.model";
import { ArtistInviteCommandSchema, ArtistIntakeSchema, createArtistInviteSecret, hashArtistInviteToken, intakeResearchCandidates, nextInviteFollowUp, type ArtistInvite, type ArtistIntake } from "../application/artist-intake";
import { ArtistSlugSchema } from "../application/artist.validation";

function toInvite(row: Omit<ArtistInvite, "id"> & { _id: unknown }): ArtistInvite {
  return { id: String(row._id), artistId: row.artistId, artistSlug: row.artistSlug, artistName: row.artistName,
    status: row.status, expiresAt: row.expiresAt, createdAt: row.createdAt, createdBy: row.createdBy,
    sentAt: row.sentAt, followUpAt: row.followUpAt, followUpDueAt: row.followUpDueAt,
    submittedAt: row.submittedAt, revokedAt: row.revokedAt };
}

export async function createArtistInvitation(rawSlug: unknown, actor: string) {
  const slug = ArtistSlugSchema.parse(rawSlug);
  if (!actor.trim() || actor.length > 200) throw new Error("Admin required.");
  await connectDB();
  const artist = await Artist.findOne({ slug, mergedInto: null }).select("name slug").lean();
  if (!artist) throw new Error("Active artist not found.");
  const secret = createArtistInviteSecret();
  const invite = await Invite.create({ artistId: String(artist._id), artistSlug: artist.slug, artistName: artist.name,
    tokenHash: secret.tokenHash, expiresAt: secret.expiresAt, status: "open", createdBy: actor });
  return { id: String(invite._id), token: secret.token, expiresAt: secret.expiresAt };
}

export async function listArtistInvitations(rawSlug: unknown) {
  const slug = ArtistSlugSchema.parse(rawSlug);
  await connectDB();
  const rows = await Invite.find({ artistSlug: slug }).sort({ createdAt: -1, _id: -1 }).limit(50).maxTimeMS(10_000).lean();
  return rows.map(toInvite);
}

export async function listDueArtistInvitations(now = new Date()) {
  await connectDB();
  const rows = await Invite.find({ status: "open", expiresAt: { $gt: now }, followUpDueAt: { $lte: now } })
    .sort({ followUpDueAt: 1, _id: 1 }).limit(50).maxTimeMS(10_000).lean();
  return rows.map(toInvite);
}

export async function updateArtistInvitation(input: unknown, now = new Date()) {
  const command = ArtistInviteCommandSchema.parse(input);
  await connectDB();
  const filter = { _id: command.id, artistSlug: command.slug, status: "open", expiresAt: { $gt: now } };
  const row = await Invite.findOne(filter).lean();
  if (!row) throw new Error("Invitation is no longer open.");
  if (command.action === "sent" && row.sentAt) throw new Error("Already marked sent.");
  if (command.action === "followed-up" && !row.sentAt) throw new Error("Record sending first.");
  const due = nextInviteFollowUp(now,row.expiresAt);
  const updates = command.action === "revoke" ? { $set: { status: "revoked", revokedAt: now }, $unset: { followUpDueAt: 1 } }
    : { $set: { ...(command.action === "sent" ? { sentAt: now } : { followUpAt: now }), ...(due ? { followUpDueAt: due } : {}) },
      ...(!due ? { $unset: { followUpDueAt: 1 } } : {}) };
  const result = await Invite.updateOne({ ...filter, updatedAt: row.updatedAt }, updates, { runValidators: true, upsert: false });
  if (result.matchedCount !== 1) throw new Error("Invitation changed. Refresh.");
}

/** Public read exposes only artist display name, not the invitation ID or history. */
export async function readArtistInvitation(token: unknown, now = new Date()) {
  const hash = hashArtistInviteToken(token);
  await connectDB();
  const row = await Invite.findOne({ tokenHash: hash, status: "open", expiresAt: { $gt: now } }).lean();
  if (!row) return null;
  const artist = await Artist.findOne({ _id: row.artistId, slug: row.artistSlug, mergedInto: null }).select("name").lean();
  return artist ? { artistName: artist.name } : null;
}

export async function submitArtistInvitationTransaction(hash: string, input: ArtistIntake, session: ClientSession, now = new Date()) {
  const filter = { tokenHash: hash, status: "open", expiresAt: { $gt: now } };
  const row = await Invite.findOne(filter).session(session).lean();
  if (!row) throw new Error("Invitation is unavailable.");
  const invite = toInvite(row);
  const artist = await Artist.findOne({ _id: invite.artistId, slug: invite.artistSlug, mergedInto: null }).select("name slug __v").session(session).lean();
  if (!artist) throw new Error("Artist is no longer active.");
  const proposals = intakeResearchCandidates(invite, artist.__v ?? 0, input);
  const consumed = await Invite.updateOne({ ...filter, _id: row._id }, {
    $set: { status: "submitted", submittedAt: now, consentAt: now }, $unset: { followUpDueAt: 1 },
  }, { session, runValidators: true, upsert: false });
  if (consumed.matchedCount !== 1) throw new Error("Invitation is no longer open.");
  await Suggestion.insertMany(proposals.map(proposal => ({ ...proposal, status: "pending", createdAt: now, updatedAt: now })), { session, ordered: true });
  return proposals.length;
}

export async function submitArtistInvitation(token: unknown, raw: unknown) {
  const hash = hashArtistInviteToken(token);
  const input = ArtistIntakeSchema.parse(raw);
  return withCatalogueTransaction(session => submitArtistInvitationTransaction(hash, input, session));
}
