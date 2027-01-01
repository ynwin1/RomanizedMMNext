"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/infrastructure/auth";
import { songService, generateSongMoodPreview, moodometerService } from "@/modules/songs";
import { artistService, listArtistIdentities, searchArtistIdentities, planMinimalArtist, DuplicateArtistError } from "@/modules/artists";
import {songRequestService} from "@/modules/requests";
import { AdminSongGenerationInputSchema } from "@/modules/admin/application/admin-song-generation.service";
import { after } from "next/server";
import { z } from "zod";
import { createGenerationJob, readGenerationJob, runGenerationJob } from "@/infrastructure/jobs/song-generation";
import { logger } from "@/infrastructure/logging/logger";
import { directSongGenerationFailureMessage } from "./song-generation-error";
import { createSongActionHandler } from "./song-action-handler";
import type { SongFormState } from "./song-form.data";

const actions = createSongActionHandler({
  authorize: requireAdmin,
  songs: songService,
  async verifyRequest(requestId){
    const request=await songRequestService.getAdminDetail(requestId);
    if(request.status!=="accepted"||request.fulfilledSongMmid)throw new Error("Request unavailable");
  },
  fulfillRequest:(requestId,mmid,actor)=>songRequestService.fulfillWithSong(requestId,mmid,actor),
  async afterCreate(id) {
    const draft = await generateSongMoodPreview(id);
    await moodometerService.saveDraft(id, draft);
  },
  saved(id, moodStatus, fulfillmentFailed) {
    revalidatePath("/", "layout");
    redirect("/admin/songs/" + id + "/edit?saved=1" + (moodStatus ? "&mood=" + moodStatus : "") + (fulfillmentFailed ? "&requestLinkFailed=1" : ""));
  },
  logFailure(error) { logger.error("Admin song save failed", error); },
});

export async function createSongAction(previous: SongFormState, form: FormData): Promise<SongFormState> {
  return actions.create(previous, form);
}
export async function updateSongAction(id: number, revision: number, previous: SongFormState, form: FormData): Promise<SongFormState> {
  return actions.update(id, revision, previous, form);
}


export async function generateSongAiContentAction(input: {
  requestId: string;
  burmeseLyrics: string;
  songName?: string;
  artistNames?: string[];
}) {
  const principal = await requireAdmin();
  const requestId = z.string().uuid().parse(input.requestId);
  try {
    const parsed = AdminSongGenerationInputSchema.parse({
      burmeseLyrics: input.burmeseLyrics,
      songName: input.songName,
      artistNames: input.artistNames,
    });
    await createGenerationJob(requestId, principal.userId, parsed);
    after(() => runGenerationJob(requestId, principal.userId));
    logger.info("Admin song generation queued", { requestId });
    return { ok: true as const, requestId };
  } catch (error) {
    logger.error("Admin song generation could not start", error, { requestId });
    return { ok: false as const, message: directSongGenerationFailureMessage(error) };
  }
}

export async function getSongGenerationJobAction(requestId: string) {
  const principal = await requireAdmin();
  const id = z.string().uuid().parse(requestId);
  const job = await readGenerationJob(id, principal.userId);
  if (job?.status === "queued") after(() => runGenerationJob(id, principal.userId));
  return job;
}

export async function searchSongArtistsAction(query: string) {
  await requireAdmin();
  const q = z.string().trim().max(500).parse(query);
  return q ? searchArtistIdentities(await listArtistIdentities(), q) : [];
}

/** Explicit admin action only; a minimal profile gets no invented metadata. */
export async function createSongArtistAction(name: string) {
  const principal = await requireAdmin();
  const parsed = z.string().trim().min(1).max(500).safeParse(name);
  if (!parsed.success) return { ok: false as const, message: "Enter an artist name." };
  try {
    const plan = planMinimalArtist(await listArtistIdentities(), parsed.data);
    if (plan.kind === "existing") return { ok: true as const, artist: plan.artist };
    const artist = await artistService.createArtist(plan.artist, principal.userId);
    revalidatePath("/admin/artists");
    return { ok: true as const, artist: { id: artist.id, name: artist.name, slug: artist.slug } };
  } catch (error) {
    if (error instanceof DuplicateArtistError) return { ok: false as const, message: "A profile was created concurrently. Search for it again." };
    logger.error("Inline artist creation failed", error);
    return { ok: false as const, message: "Unable to create a profile. Check existing matches and try again." };
  }
}
