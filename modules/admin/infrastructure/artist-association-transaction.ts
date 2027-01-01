import { withCatalogueTransaction } from "@/infrastructure/database/catalogue-transaction";
import { repairArtistSongReferences } from "@/modules/artists";
import { repairSongArtistCredits } from "@/modules/songs";
import type { ArtistAssociationBatch } from "../application/artist-association";

export async function commitArtistAssociationBatch(batch: ArtistAssociationBatch, actor: string) {
  await withCatalogueTransaction(async session => {
    // No parallel operations within a Mongo transaction. Any stale row or write
    // failure rolls back both the song-side IDs and reverse artist references.
    for (const artist of batch.artists) await repairArtistSongReferences(artist, actor, session);
    for (const song of batch.songs) await repairSongArtistCredits(song, actor, session);
  });
}
