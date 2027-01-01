"use server";
import { headers } from "next/headers";
import { ArtistCommunitySuggestionService, artistResearchService, enforceArtistCommunityQuota } from "@/modules/artists";

export async function submitArtistSuggestion(slug: string, _state: { code?: string; ok?: boolean }, form: FormData): Promise<{ code?: string; ok?: boolean }> {
  const service = new ArtistCommunitySuggestionService({
    quota: async () => enforceArtistCommunityQuota(await headers()),
    stage: (slug,input,actor) => artistResearchService.stage(slug,input,actor),
  });
  try {
    const result = await service.submit(slug, { field: form.get("field"), value: form.get("value"),
      sourceUrl: form.get("sourceUrl"), context: form.get("context") || undefined,
      confirmed: form.get("confirmed") === "on" });
    return result.accepted ? { ok: true, code: "received" } : { code: "rate-limit" };
  } catch {
    // Never log the public form payload or include internal database errors in the response.
    return { code: "failed" };
  }
}
