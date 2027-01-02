"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { listArtistsForHealth } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { commitArtistAssociationBatch } from "@/modules/admin";
import { applyArtistAssociationRepair } from "@/modules/admin/application/artist-association";

export async function applyAssociationRepair(_previous: {repaired: number; message: string} | null, form: FormData) {
  const principal = await requireAdmin();
  let result: {repaired: number; message: string};
  try {
    result = await applyArtistAssociationRepair({
      authorize: async () => principal, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth,
      commit: commitArtistAssociationBatch,
    }, { selected: form.getAll("song"), confirmed: form.get("confirmed") === "on", scope: form.get("scope") ?? undefined, artistId: form.get("artistId") ?? undefined });
  } catch (error) {
    logger.error("Artist association repair transaction failed", error);
    return { repaired: 0, message: "Could not fix the links. Reload and try again." };
  }
  if (result.repaired) {
    try {revalidatePath("/", "layout");} catch (error) {logger.error("Artist association refresh failed", error);}
  }
  return result;
}
