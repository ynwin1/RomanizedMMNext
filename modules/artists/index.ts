import { ArtistService } from "./application/artist.service";
import { MongoArtistRepository } from "./infrastructure/artist.repository";

const artistRepository = new MongoArtistRepository();

export const artistService = new ArtistService(artistRepository);

export * from "./domain/artist.types";
export * from "./application/artist.dto";
export * from "./application/artist.validation";
export * from "./application/artist-write.error";

export { listArtistsForHealth } from "./infrastructure/artist-health.repository";

export { repairArtistSongReferences } from "./infrastructure/artist-association-repair.repository";

export { listArtistIdentities } from "./infrastructure/artist-identity.repository";
export { planMinimalArtist, searchArtistIdentities } from "./application/artist-identity";
export type { ArtistIdentity } from "./application/artist-identity";
export { readArtistLinkProfiles, updateArtistSongLink } from "./infrastructure/artist-song-links.repository";
export type { ArtistLinkProfile } from "./infrastructure/artist-song-links.repository";
