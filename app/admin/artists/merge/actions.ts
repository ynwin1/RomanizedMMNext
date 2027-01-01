"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { artistService, listArtistsForHealth, hasArchivedArtistRedirects } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { loadArtistHealthSnapshot } from "@/modules/admin/application/artist-health";
import { applyArtistMerge, buildArtistMergePlan } from "@/modules/admin/application/artist-merge-plan";
import { commitArtistMerge } from "@/modules/admin";

export async function applyArtistMergeAction(_previous: { merged: boolean; message: string } | null, form: FormData) {
  const principal = await requireAdmin();
  let result;
  try {
    result = await applyArtistMerge({
      authorize: async () => principal,
      async preview(source, target) {
        const [a, b, snapshot] = await Promise.all([artistService.getArtistForEdit(source), artistService.getArtistForEdit(target),
          loadArtistHealthSnapshot({ authorize: async () => principal, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth })]);
        return buildArtistMergePlan(a, b, snapshot.songs, await hasArchivedArtistRedirects(a.id));
      },
      commit: commitArtistMerge,
    }, { source: form.get("source"), target: form.get("target"), fingerprint: form.get("fingerprint"), confirmed: form.get("confirmed") === "on" });
  } catch (error) {
    logger.error("Artist merge transaction failed", error);
    return { merged: false, message: "Merge outcome could not be confirmed. Refresh the preview and check whether the source is archived before retrying. A canonical target with existing redirects cannot be archived; no nontransactional fallback was attempted." };
  }
  if (result.merged) {
    try { revalidatePath("/", "layout"); } catch (error) { logger.error("Artist merge cache refresh failed", error); }
  }
  return result;
}
