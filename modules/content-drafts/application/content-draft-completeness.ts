import type { ContentDraftRecord } from "../domain/content-draft.types";
import { evaluateDraftMetadataCompleteness } from "./content-draft-metadata";

export interface DraftAdminInputCompleteness {
  complete: boolean;
  metadataComplete: boolean;
  artistsComplete: boolean;
}

export function draftArtistsResolved(artists: ContentDraftRecord["artists"]): boolean {
  const ids = new Set<string>();
  return artists.length > 0 && artists.every(artist => {
    if (artist.kind !== "resolved" || !/^[a-f0-9]{24}$/i.test(artist.artistId) ||
        !artist.slug || ids.has(artist.artistId)) return false;
    ids.add(artist.artistId);
    return true;
  });
}

export function evaluateDraftAdminInputCompleteness(
  draft: ContentDraftRecord,
): DraftAdminInputCompleteness {
  const metadataComplete = evaluateDraftMetadataCompleteness(draft.metadata).complete;
  const artistsComplete = draftArtistsResolved(draft.artists);

  return {
    complete: metadataComplete && artistsComplete,
    metadataComplete,
    artistsComplete,
  };
}
