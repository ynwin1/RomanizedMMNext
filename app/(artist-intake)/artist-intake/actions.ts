"use server";
import { readArtistInvitation, submitArtistInvitation, researchFormValues } from "@/modules/artists";

export async function lookupInvitationAction(token: string) {
  try { return await readArtistInvitation(token); } catch { return null; }
}
export async function submitInvitationAction(token: string, _state: { message?: string; ok?: boolean }, form: FormData): Promise<{ message?: string; ok?: boolean }> {
  try {
    const source = form.get("sourceUrl"), notes = form.get("notes");
    await submitArtistInvitation(token, {
      values: researchFormValues(form),
      sourceUrl: typeof source === "string" ? source.trim() || undefined : undefined,
      notes: typeof notes === "string" ? notes.trim() || undefined : undefined,
      authorized: form.get("authorized") === "on", publicationConsent: form.get("consent") === "on",
    });
    return { ok: true, message: "Thank you! Your response has been received. The RomanizedMM team will review your details before making them public." };
  } catch {
    // Deliberately avoid logging raw tokens or potentially private answers.
    return { message: "We couldn't submit your response. Check that you entered at least one detail, valid links, and ticked both confirmations. If the invitation is no longer available, ask RomanizedMM for a new link." };
  }
}
