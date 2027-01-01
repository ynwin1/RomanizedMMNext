import { z } from "zod";
import { ArtistRevisionSchema, ArtistSlugSchema } from "./artist.validation";
import { ARTIST_RESEARCH_FIELDS, ArtistResearchSourceSchema, validateArtistResearchValue, type ArtistResearchField } from "./artist-research.validation";
import type { ArtistResearchRecord } from "./artist-research.service";
import type { ArtistEditRecord } from "./artist.dto";

export const ArtistResearchIdSchema = z.string().regex(/^[a-f0-9]{24}$/i);
export const ArtistResearchQueueSchema = z.object({
  status: z.enum(["pending", "accepted", "rejected"]).default("pending"),
  slug: ArtistSlugSchema.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
}).strict();
export type ArtistResearchQueue = z.infer<typeof ArtistResearchQueueSchema>;

export const ArtistResearchReviewSchema = z.object({
  id: ArtistResearchIdSchema,
  decision: z.enum(["accepted", "rejected"]),
  revision: ArtistRevisionSchema.optional(),
  note: z.string().trim().max(2000).optional(),
  confirmed: z.literal(true),
}).strict().superRefine((value, ctx) => {
  if (value.decision === "accepted" && value.revision === undefined)
    ctx.addIssue({ code: "custom", path: ["revision"], message: "Current artist revision is required." });
});
export type ArtistResearchReview = z.infer<typeof ArtistResearchReviewSchema>;

export function currentResearchField(artist: Pick<ArtistEditRecord, "socials"> & Partial<ArtistEditRecord>, field: ArtistResearchField): unknown {
  if (!(ARTIST_RESEARCH_FIELDS as readonly string[]).includes(field)) throw new Error("Unsupported research field.");
  return field.startsWith("socials.")
    ? artist.socials?.[field.slice(8) as keyof NonNullable<ArtistEditRecord["socials"]>]
    : artist[field as keyof ArtistEditRecord];
}

export function prepareResearchApproval(candidate: ArtistResearchRecord, artist: Pick<ArtistEditRecord, "id" | "slug" | "revision" | "mergedInto"> & Partial<ArtistEditRecord>, review: ArtistResearchReview) {
  if (candidate.status !== "pending" || candidate.id !== review.id) throw new Error("Suggestion is no longer pending.");
  if (review.decision !== "accepted" || artist.id !== candidate.artistId || artist.slug !== candidate.artistSlug ||
      artist.mergedInto || artist.revision !== review.revision) throw new Error("Artist changed. Refresh and review the current values.");
  ArtistResearchSourceSchema.parse(candidate.source);
  const value = validateArtistResearchValue(candidate.field, candidate.value);
  return { field: candidate.field, value, previousValue: currentResearchField(artist, candidate.field) ?? null };
}

export class ArtistResearchReviewService {
  constructor(private readonly persist: (review: ArtistResearchReview, actor: string) => Promise<void>) {}
  async review(input: unknown, actor: string) {
    if (!actor.trim() || actor.length > 200) throw new Error("Reviewer is required.");
    await this.persist(ArtistResearchReviewSchema.parse(input), actor);
  }
}
