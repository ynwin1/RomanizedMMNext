import { withCatalogueTransaction } from "@/infrastructure/database/catalogue-transaction";
import { createBackfilledArtist } from "@/modules/artists";
import { repairSongArtistCredits } from "@/modules/songs";
import type { SongArtist } from "@/modules/songs";
import type { BackfillCandidate, BackfillSongLink } from "../application/artist-backfill";

/** Only reviewed name-only credits are changed; other credits stay exactly as observed. */
export async function commitArtistBackfill(candidates: BackfillCandidate[], actor: string) {
  await withCatalogueTransaction(async session => {
    const songs = new Map<number, BackfillSongLink & { after: SongArtist[] }>();
    for (const candidate of candidates) {
      const artistId = await createBackfilledArtist({
        name: candidate.name, slug: candidate.slug, songs: candidate.links.map(link => link.mmid),
      }, actor, session);
      for (const link of candidate.links) {
        let row = songs.get(link.mmid);
        if (!row) {
          row = { ...link, after: link.before.map(credit => ({ ...credit })) };
          songs.set(link.mmid, row);
        }
        const credit = row.after[link.index];
        if (row.revision !== link.revision || JSON.stringify(row.before) !== JSON.stringify(link.before) ||
            !credit || credit.slug || credit.artistId) throw Error("Conflicting reviewed song credits");
        row.after[link.index] = { ...credit, slug: candidate.slug, artistId };
      }
    }
    for (const row of songs.values()) await repairSongArtistCredits(row, actor, session);
  });
}
