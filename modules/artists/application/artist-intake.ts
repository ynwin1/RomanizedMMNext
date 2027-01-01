import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { ArtistResearchValuesSchema, flattenArtistResearchValues } from "./artist-research.validation";
import { ArtistResearchIdSchema } from "./artist-research-review";
import { ArtistSlugSchema } from "./artist.validation";
import { researchFingerprint, type ResearchCandidate } from "./artist-research.service";

const DAY_MS = 86_400_000;
export const ArtistInviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export function hashArtistInviteToken(token: unknown) {
  return createHash("sha256").update(ArtistInviteTokenSchema.parse(token)).digest("hex");
}
export function createArtistInviteSecret(now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashArtistInviteToken(token), expiresAt: new Date(now.getTime() + 30 * DAY_MS) };
}
export const ArtistInviteCommandSchema = z.object({
  slug: ArtistSlugSchema,
  id: ArtistResearchIdSchema,
  action: z.enum(["sent", "followed-up", "revoke"]),
}).strict();

export const ArtistIntakeSchema = z.object({
  values: ArtistResearchValuesSchema,
  sourceUrl: z.string().url().max(2048).refine(value => /^https?:\/\//i.test(value)).optional(),
  notes: z.string().trim().max(2000).optional(),
  authorized: z.literal(true),
  publicationConsent: z.literal(true),
}).strict().superRefine((input, ctx) => {
  const fields = flattenArtistResearchValues(input.values);
  if (!fields.length) ctx.addIssue({ code: "custom", path: ["values"], message: "Provide at least one artist detail." });
  if (JSON.stringify(input.values).length > 50_000) ctx.addIssue({ code: "custom", path: ["values"], message: "Keep your response within 50,000 characters." });
});
export type ArtistIntake = z.infer<typeof ArtistIntakeSchema>;

export type ArtistInvite = {
  id: string; artistId: string; artistSlug: string; artistName: string;
  status: "open" | "submitted" | "revoked"; expiresAt: Date; createdAt: Date;
  createdBy: string; sentAt?: Date; followUpAt?: Date; followUpDueAt?: Date; submittedAt?: Date; revokedAt?: Date;
};
export function inviteIsOpen(invite: Pick<ArtistInvite, "status" | "expiresAt">, now: Date) {
  return invite.status === "open" && invite.expiresAt.getTime() > now.getTime();
}
export function nextInviteFollowUp(now: Date, expiry: Date) {
  const date = new Date(now.getTime() + 7 * DAY_MS);
  return date < expiry ? date : undefined;
}

export function intakeResearchCandidates(invite: ArtistInvite, revision: number, input: ArtistIntake): ResearchCandidate[] {
  const value = ArtistIntakeSchema.parse(input);
  const source = { kind: "artist-response" as const, submissionId: invite.id, url: value.sourceUrl,
    notes: ["Invitation respondent attested that they are the artist or authorized representative and consented to publication after review.", value.notes].filter(Boolean).join("\n") };
  return flattenArtistResearchValues(value.values).map(({ field, value: proposal }) => ({
    artistId: invite.artistId, artistSlug: invite.artistSlug, artistName: invite.artistName, baseRevision: revision,
    field, value: proposal, source, createdBy: "artist-invite:" + invite.id,
    fingerprint: researchFingerprint(invite.artistId, field, proposal, source),
  }));
}
