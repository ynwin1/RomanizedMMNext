"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { artistService, listArtistsForHealth } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { applyArtistBackfill, type ArtistBackfillResult } from "@/modules/admin/application/artist-backfill";

export async function applyBackfillAction(_previous: ArtistBackfillResult | null, form: FormData): Promise<ArtistBackfillResult> {
  const principal = await requireAdmin();
  let result: ArtistBackfillResult;
  try {
    result = await applyArtistBackfill({
      authorize: async () => principal,
      listArtists: listArtistsForHealth,
      listSongs: listSongsForArtistHealth,
      create: (input, actor) => artistService.createArtist(input, actor),
      logFailure: error => logger.error("Artist backfill profile creation failed", error),
    }, { selected: form.getAll("candidate"), confirmed: form.get("confirmed") === "on" });
  } catch (error) {
    logger.error("Artist backfill preview failed", error);
    return { message: "Could not complete the backfill. Refresh and inspect current profiles before retrying.", created: [], skipped: 0, failed: 0 };
  }
  if (result.created.length) {
    try { revalidatePath("/", "layout"); }
    catch (error) { logger.error("Artist backfill refresh failed", error); }
  }
  return result;
}
