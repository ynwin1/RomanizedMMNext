"use server";
import { requireAdmin } from "@/infrastructure/auth";
import { revalidatePath } from "next/cache";
import { artistResearchReviewService } from "@/modules/artists";
import { logger } from "@/infrastructure/logging/logger";

export async function reviewResearchAction(id: string, revision: number | undefined, _state: { message?: string; ok?: boolean }, form: FormData): Promise<{ message?: string; ok?: boolean }> {
  const principal = await requireAdmin();
  try {
    await artistResearchReviewService.review({ id, revision, decision: form.get("decision"),
      note: form.get("note") || undefined, confirmed: form.get("confirmed") === "on" }, principal.userId);
  } catch (error) {
    logger.error("Research review could not commit", error);
    return { message: "Review could not be completed. Refresh to check the current artist and suggestion status before retrying." };
  }
  try { revalidatePath("/", "layout"); } catch (error) { logger.error("Research review cache refresh failed", error); }
  return { ok: true, message: "Review saved. Accepted suggestions update only the reviewed field." };
}
