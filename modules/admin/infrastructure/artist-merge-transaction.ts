import { withCatalogueTransaction } from "@/infrastructure/database/catalogue-transaction";
import { mergeArtistProfiles } from "@/modules/artists";
import { repairSongArtistCredits } from "@/modules/songs";
import { ARTIST_MERGE_SONG_LIMIT, type ArtistMergePlan } from "../application/artist-merge-plan";

export async function commitArtistMerge(plan: ArtistMergePlan, actor: string) {
  if (plan.blockers.length || plan.changes.length > ARTIST_MERGE_SONG_LIMIT) throw new Error("Unsafe merge plan.");
  await withCatalogueTransaction(async session => {
    await mergeArtistProfiles(plan, actor, session);
    for (const change of plan.changes) await repairSongArtistCredits(change, actor, session);
  });
}
