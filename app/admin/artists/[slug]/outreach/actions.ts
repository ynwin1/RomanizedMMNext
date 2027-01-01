"use server";
import { requireAdmin } from "@/infrastructure/auth";
import { createArtistInvitation, updateArtistInvitation } from "@/modules/artists";
import { SITE_ORIGIN } from "@/shared/seo-urls";
import { revalidatePath } from "next/cache";

type State = { message?: string; link?: string };
export async function createInvitationAction(slug: string, _state: State, form: FormData): Promise<State> {
  const principal = await requireAdmin();
  if (form.get("confirmed") !== "on") return { message: "Confirm creation of a private invitation." };
  try {
    const result = await createArtistInvitation(slug, principal.userId);
    // Fragment prevents the secret entering ordinary URL access/referrer logs.
    const link = SITE_ORIGIN + "/artist-intake#" + result.token;
    revalidatePath("/admin/artists/" + encodeURIComponent(slug) + "/outreach");
    return { link, message: "Copy this link now. It is not stored and cannot be retrieved later. No message was sent." };
  } catch {
    return { message: "Could not create an invitation. Refresh the history and try again." };
  }
}

export async function updateInvitationAction(slug: string, _state: State, form: FormData): Promise<State> {
  await requireAdmin();
  try {
    await updateArtistInvitation({ slug, id: form.get("id"), action: form.get("action") });
    revalidatePath("/admin/artists/" + encodeURIComponent(slug) + "/outreach");
    revalidatePath("/admin/artists/outreach");
    return { message: "Invitation tracking updated." };
  } catch {
    return { message: "Invitation could not be updated. It may have expired or changed; refresh and check." };
  }
}
