"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { artistService, ensureMinimalArtistProfile } from "@/modules/artists";
import { contentDraftService } from "@/modules/content-drafts";
import {
  ingestionService,
  ingestionWorkflowService,
  IngestionArtistResolutionService,
  IngestionGenerationService,
  IngestionMetadataService,
  IngestionReviewService,
} from "@/modules/ingestions";
import { publishingService } from "@/modules/publishing";
import { createCatalogueContentGenerationService } from "@/integrations/ai/create-catalogue-content-generation.service";
import { createIngestionActionHandler, type IngestionActionState } from "./ingestion-action-handler";

async function generateAiContent(ingestionId: string, updatedBy: string) {
  const generation = createCatalogueContentGenerationService();
  const workflow = new IngestionGenerationService(ingestionService, contentDraftService, generation);
  return workflow.generateAll(ingestionId, updatedBy);
}

async function saveMetadata(
  ingestionId: string,
  input: Parameters<IngestionMetadataService["save"]>[1],
  updatedBy: string,
) {
  return new IngestionMetadataService(ingestionService, contentDraftService)
    .save(ingestionId, input, updatedBy);
}

async function saveReview(
  ingestionId: string,
  input: Parameters<IngestionReviewService["save"]>[1],
  updatedBy: string,
) {
  return new IngestionReviewService(ingestionService, contentDraftService)
    .save(ingestionId, input, updatedBy);
}

function artistWorkflow() {
  return new IngestionArtistResolutionService(
    ingestionService,
    contentDraftService,
    artistService,
    ensureMinimalArtistProfile,
  );
}

const actions = createIngestionActionHandler({
  authorize: requireAdmin,
  workflow: ingestionWorkflowService,
  generateAiContent,
  saveMetadata,
  saveReview,
  publishSong: (ingestionId, updatedBy) =>
    publishingService.publish(ingestionId, updatedBy),
  resolveArtist: (ingestionId, input, updatedBy) =>
    artistWorkflow().resolve(ingestionId, input, updatedBy),
  addArtist: (ingestionId, input, updatedBy) =>
    artistWorkflow().add(ingestionId, input, updatedBy),
  removeArtist: (ingestionId, input, updatedBy) =>
    artistWorkflow().remove(ingestionId, input, updatedBy),
  confirmArtists: (ingestionId, input, updatedBy) =>
    artistWorkflow().confirm(ingestionId, input, updatedBy),
  started(ingestionId) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId);
  },
  aiGenerated(ingestionId) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId + "?aiGenerated=1");
  },
  generationFailed(ingestionId, reason) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId + "?generationFailed=1" + (reason ? "&generationFailureReason=" + encodeURIComponent(reason) : ""));
  },
  metadataSaved(ingestionId) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId + "?metadataSaved=1");
  },
  reviewSaved(ingestionId) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId + "?reviewSaved=1");
  },
  published(song) {
    revalidatePath("/admin", "layout");
    revalidatePath("/en", "layout");
    const name = song.songName.split("(")[0].trim().replace(/\s/g, "");
    redirect("/en/song/" + encodeURIComponent(name || "song") + "/" + song.mmid);
  },
  artistChanged(ingestionId) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId + "?artistChanged=1");
  },
  artistsConfirmed(ingestionId) {
    revalidatePath("/admin", "layout");
    redirect("/admin/ingestions/" + ingestionId);
  },
  logFailure(error) {
    logger.error("Admin ingestion workflow failed", error);
  },
});

export async function startIngestionAction(
  requestId: string,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.start(requestId, previous, form);
}

export async function saveIngestionSourceAction(
  ingestionId: string,
  ingestionRevision: number,
  draftRevision: number,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.saveSource(ingestionId, ingestionRevision, draftRevision, previous, form);
}

export async function generateAiContentAction(
  ingestionId: string,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.generateAiContent(ingestionId, previous, form);
}

export async function saveIngestionReviewAction(
  ingestionId: string,
  draftId: string,
  draftRevision: number,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.saveReview(ingestionId, draftId, draftRevision, previous, form);
}

export async function saveIngestionMetadataAction(
  ingestionId: string,
  draftId: string,
  draftRevision: number,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.saveMetadata(ingestionId, draftId, draftRevision, previous, form);
}

export async function resolveDraftArtistAction(
  ingestionId: string,
  draftId: string,
  draftRevision: number,
  artistIndex: number,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.resolveArtist(ingestionId, draftId, draftRevision, artistIndex, previous, form);
}

export async function addDraftArtistAction(
  ingestionId: string,
  draftId: string,
  draftRevision: number,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.addArtist(ingestionId, draftId, draftRevision, previous, form);
}

export async function removeDraftArtistAction(
  ingestionId: string,
  draftId: string,
  draftRevision: number,
  artistIndex: number,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.removeArtist(ingestionId, draftId, draftRevision, artistIndex, previous, form);
}

export async function confirmDraftArtistsAction(
  ingestionId: string,
  draftId: string,
  previous: IngestionActionState,
  form: FormData,
) {
  return actions.confirmArtists(ingestionId, draftId, previous, form);
}


export async function createDraftArtistProfileAction(
  ingestionId: string, draftId: string, draftRevision: number, artistIndex: number,
  _previous: IngestionActionState, _form: FormData,
): Promise<IngestionActionState> {
  const principal = await requireAdmin();
  try {
    await artistWorkflow().createProfile(ingestionId, { draftId, draftRevision, artistIndex }, principal.userId);
  } catch (error) {
    logger.error("Draft artist creation failed", error);
    return { message: "Unable to link the artist. Refresh and review existing profiles before retrying; a basic profile may already have been created." };
  }
  revalidatePath("/admin", "layout");
  redirect("/admin/ingestions/" + ingestionId + "?artistChanged=1");
}
