import { artistIdentityNames, normalizeArtistName } from "@/modules/artists/domain/artist-name";
import type { ArtistIdentity } from "@/modules/artists/application/artist-identity";
import { ContentDraftConflictError } from "@/modules/content-drafts/application/content-draft-write.error";
import type { ArtistService } from "@/modules/artists/application/artist.service";
import type { ContentDraftService } from "@/modules/content-drafts/application/content-draft.service";
import { evaluateDraftAdminInputCompleteness } from "@/modules/content-drafts";
import type { IngestionService } from "./ingestion.service";
import {
  DraftArtistResolutionError,
  IngestionArtistResolutionStateError,
} from "./ingestion-artist-resolution.error";
import {
  AddDraftArtistSchema,
  ConfirmDraftArtistsSchema,
  RemoveDraftArtistSchema,
  ResolveDraftArtistSchema,
  type AddDraftArtistInput,
  type ConfirmDraftArtistsInput,
  type RemoveDraftArtistInput,
  type ResolveDraftArtistInput,
} from "./ingestion-artist-resolution.validation";

export class IngestionArtistResolutionService {
  constructor(
    private readonly ingestions: Pick<IngestionService, "getById" | "transition">,
    private readonly drafts: Pick<ContentDraftService, "getById" | "update">,
    private readonly artists: Pick<ArtistService, "getBySlug">,
    private readonly ensureProfile?: (name: string, actor: string) => Promise<ArtistIdentity>,
  ) {}

  private async editable(ingestionId: unknown, draftId: string) {
    const ingestion = await this.ingestions.getById(ingestionId);
    if (ingestion.status !== "needs_admin_input" && ingestion.status !== "ready_for_review") {
      throw new IngestionArtistResolutionStateError();
    }

    const draft = await this.drafts.getById(draftId);
    if (draft.ingestionId !== ingestion.id) {
      throw new DraftArtistResolutionError("The content draft does not belong to this ingestion.");
    }

    return { ingestion, draft };
  }

  async resolve(ingestionId: unknown, input: ResolveDraftArtistInput, updatedBy?: string) {
    const parsed = ResolveDraftArtistSchema.parse(input);
    const { draft } = await this.editable(ingestionId, parsed.draftId);

    const currentArtist = draft.artists[parsed.artistIndex];
    if (!currentArtist) throw new DraftArtistResolutionError("Draft artist index is out of range.");
    if (draft.revision !== parsed.draftRevision) throw new ContentDraftConflictError();

    const canonical = await this.artists.getBySlug(parsed.artistSlug);
    if (canonical.mergedInto) throw new DraftArtistResolutionError("This profile is archived. Select the canonical artist.");
    const duplicateCanonical = draft.artists.some(
      (artist, index) =>
        index !== parsed.artistIndex &&
        artist.kind === "resolved" &&
        artist.artistId === canonical.id,
    );
    if (duplicateCanonical) {
      throw new DraftArtistResolutionError("That canonical artist is already on this draft.");
    }

    const artists = draft.artists.map((artist, index) =>
      index === parsed.artistIndex
        ? { kind: "resolved" as const, artistId: canonical.id, name: artistIdentityNames(canonical).includes(normalizeArtistName(currentArtist.name)) ? currentArtist.name : canonical.name, slug: canonical.slug }
        : artist,
    );

    await this.drafts.update(draft.id, parsed.draftRevision, { artists }, updatedBy);
    return this.drafts.getById(draft.id);
  }

  async createProfile(ingestionId: unknown, input: RemoveDraftArtistInput, actor: string) {
    const parsed = RemoveDraftArtistSchema.parse(input);
    const { draft } = await this.editable(ingestionId, parsed.draftId);
    if (draft.revision !== parsed.draftRevision) throw new ContentDraftConflictError();
    const current = draft.artists[parsed.artistIndex];
    if (!current || current.kind !== "unresolved") throw new DraftArtistResolutionError("Choose an unresolved artist.");
    if (!this.ensureProfile) throw new DraftArtistResolutionError("Artist creation is not configured.");
    const canonical = await this.ensureProfile(current.name, actor);
    return this.resolve(ingestionId, { ...parsed, artistSlug: canonical.slug }, actor);
  }

  async add(ingestionId: unknown, input: AddDraftArtistInput, updatedBy?: string) {
    const parsed = AddDraftArtistSchema.parse(input);
    const { draft } = await this.editable(ingestionId, parsed.draftId);

    if (draft.artists.length >= 30) {
      throw new DraftArtistResolutionError("A draft can have at most 30 artists.");
    }

    const normalized = normalizeArtistName(parsed.artistName);
    const duplicate = draft.artists.some(
      artist => normalizeArtistName(artist.name) === normalized,
    );
    if (duplicate) {
      throw new DraftArtistResolutionError("That artist is already on this draft.");
    }

    await this.drafts.update(
      draft.id,
      parsed.draftRevision,
      { artists: [...draft.artists, { kind: "unresolved", name: parsed.artistName }] },
      updatedBy,
    );
    return this.drafts.getById(draft.id);
  }

  async remove(ingestionId: unknown, input: RemoveDraftArtistInput, updatedBy?: string) {
    const parsed = RemoveDraftArtistSchema.parse(input);
    const { draft } = await this.editable(ingestionId, parsed.draftId);

    if (!draft.artists[parsed.artistIndex]) {
      throw new DraftArtistResolutionError("Draft artist index is out of range.");
    }

    const artists = draft.artists.filter((_, index) => index !== parsed.artistIndex);
    await this.drafts.update(draft.id, parsed.draftRevision, { artists }, updatedBy);
    return this.drafts.getById(draft.id);
  }

  async confirm(ingestionId: unknown, input: ConfirmDraftArtistsInput, updatedBy?: string) {
    const parsed = ConfirmDraftArtistsSchema.parse(input);
    const { ingestion, draft } = await this.editable(ingestionId, parsed.draftId);
    const completeness = evaluateDraftAdminInputCompleteness(draft);

    if (!completeness.artistsComplete) {
      throw new DraftArtistResolutionError("Resolve every artist before continuing.");
    }
    if (!completeness.metadataComplete) {
      throw new DraftArtistResolutionError("Complete required factual metadata before continuing.");
    }

    for (const credit of draft.artists) {
      if (credit.kind !== "resolved") throw new DraftArtistResolutionError("Resolve every artist before continuing.");
      const profile = await this.artists.getBySlug(credit.slug);
      if (profile.mergedInto || profile.id !== credit.artistId || !artistIdentityNames(profile).includes(normalizeArtistName(credit.name))) {
        throw new DraftArtistResolutionError("An artist profile changed. Select the correct profile again.");
      }
    }
    if (ingestion.status === "ready_for_review") {
      return { draft, ingestion, completeness };
    }

    const transitioned = await this.ingestions.transition(
      ingestion.id,
      ingestion.revision,
      "ready_for_review",
      updatedBy,
    );
    return { draft, ingestion: transitioned, completeness };
  }
}
