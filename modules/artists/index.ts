import { ArtistService } from "./application/artist.service";
import { MongoArtistRepository } from "./infrastructure/artist.repository";

const artistRepository = new MongoArtistRepository();

export const artistService = new ArtistService(artistRepository);

export * from "./domain/artist.types";
export * from "./application/artist.dto";
export * from "./application/artist.validation";
export * from "./application/artist-write.error";

export { listArtistsForHealth } from "./infrastructure/artist-health.repository";

export { repairArtistSongReferences, createBackfilledArtist } from "./infrastructure/artist-association-repair.repository";

import { listArtistIdentities } from "./infrastructure/artist-identity.repository";
import { planMinimalArtist } from "./application/artist-identity";
export { listArtistIdentities };
export { planMinimalArtist, searchArtistIdentities } from "./application/artist-identity";
export type { ArtistIdentity } from "./application/artist-identity";
export { readArtistLinkProfiles, updateArtistSongLink } from "./infrastructure/artist-song-links.repository";
export type { ArtistLinkProfile } from "./infrastructure/artist-song-links.repository";


/** Called only by an explicit authenticated admin action. */
export async function ensureMinimalArtistProfile(name: string, actor: string) {
  const plan = planMinimalArtist(await listArtistIdentities(), name);
  if (plan.kind === "existing") return plan.artist;
  const artist = await artistService.createArtist(plan.artist, actor);
  return { id: artist.id, name: artist.name, slug: artist.slug };
}
export { mergeArtistProfiles, hasArchivedArtistRedirects } from "./infrastructure/artist-merge.repository";
export { listArtistCatalogueProfiles } from "./infrastructure/artist-identity.repository";

import { ArtistResearchService } from "./application/artist-research.service";
import { stageArtistResearchCandidate, listArtistResearch } from "./infrastructure/artist-research.repository";
export const artistResearchService = new ArtistResearchService({
  getArtist: slug => artistService.getArtistForEdit(slug),
  stageCandidate: stageArtistResearchCandidate,
  listForArtist: listArtistResearch,
});
export * from "./application/artist-research.validation";
export type { ArtistResearchRecord, ArtistResearchStatus } from "./application/artist-research.service";
export { buildSpotifyArtistResearch } from "./application/spotify-artist-research";

import { ArtistResearchReviewService } from "./application/artist-research-review";
import { commitResearchReview } from "./infrastructure/artist-research-review.repository";
export const artistResearchReviewService = new ArtistResearchReviewService(commitResearchReview);
export { listResearchQueue, getResearchCandidate } from "./infrastructure/artist-research-review.repository";
export * from "./application/artist-research-review";
export * from "./application/artist-intake";
export { researchFormValues, researchSourceFromForm } from "./application/artist-research-form";
export { createArtistInvitation, listArtistInvitations, listDueArtistInvitations, updateArtistInvitation,
  readArtistInvitation, submitArtistInvitation } from "./infrastructure/artist-intake.repository";
export { COMMUNITY_ARTIST_FIELDS, ArtistCommunitySuggestionService } from "./application/artist-community-suggestion";
export { enforceArtistCommunityQuota } from "./infrastructure/artist-community-rate-limit";
