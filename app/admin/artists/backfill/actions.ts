"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { listArtistsForHealth } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { commitArtistBackfill } from "@/modules/admin";
import { applyArtistBackfill, type ArtistBackfillResult } from "@/modules/admin/application/artist-backfill";

export async function applyBackfillAction(_previous: ArtistBackfillResult | null, form: FormData): Promise<ArtistBackfillResult> {
  const principal = await requireAdmin();
  let result: ArtistBackfillResult;
  try {
    result = await applyArtistBackfill({
      authorize: async () => principal,
      listArtists: listArtistsForHealth,
      listSongs: listSongsForArtistHealth,
      commit: commitArtistBackfill,
    }, { selected: form.getAll("candidate"), confirmed: form.get("confirmed") === "on" });
  } catch (error) {
    logger.error("Artist backfill preview failed", error);
    return { message: "Could not create and link artists. Refresh the list before retrying.", created: [], linkedSongs: 0 };
  }
  if (result.created.length) {
    try { revalidatePath("/", "layout"); }
    catch (error) { logger.error("Artist backfill refresh failed", error); }
  }
  return result;
}
