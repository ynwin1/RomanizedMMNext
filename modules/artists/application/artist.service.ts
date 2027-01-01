import { AdminListQuerySchema } from "@/shared/admin-list";
import type { AdminPage } from "@/shared/admin-list";
import type { AdminArtistRecord, ArtistCataloguePage, ArtistEditRecord } from "./artist.dto";
import { NotFoundError } from "@/shared/errors/not-found.error";
import type { ArtistEntity } from "../domain/artist.types";
import { IArtistRepository } from "./artist.repository";
import { ArtistContentSchema, ArtistRevisionSchema, ArtistSlugSchema, CreateArtistSchema } from "./artist.validation";
import { ArtistConflictError } from "./artist-write.error";
import {normalizeArtistCatalogueQuery} from "./artist-catalogue-search";

export class ArtistService {
  constructor(private readonly artists: IArtistRepository) {}

  async createArtist(input: unknown, updatedBy?: string): Promise<ArtistEntity> {
    return this.artists.create(CreateArtistSchema.parse(input), updatedBy);
  }

  async getArtistForEdit(slug: unknown): Promise<ArtistEditRecord> {
    const artist = await this.artists.findForEdit(ArtistSlugSchema.parse(slug));
    if (!artist) throw new NotFoundError("Artist not found", "ARTIST_NOT_FOUND");
    return artist;
  }

  async updateArtist(slug: unknown, revision: unknown, input: unknown, updatedBy?: string): Promise<ArtistEntity> {
    const artistSlug = ArtistSlugSchema.parse(slug);
    const expectedRevision = ArtistRevisionSchema.parse(revision);
    const content = ArtistContentSchema.parse(input);
    const artist = await this.artists.update(artistSlug, expectedRevision, content, updatedBy);
    if (artist) return artist;
    const existing = await this.artists.findBySlug(artistSlug);
    if (!existing) throw new NotFoundError("Artist not found", "ARTIST_NOT_FOUND");
    if (existing.mergedInto) throw new ArtistConflictError("This profile is archived. Edit its canonical target instead.");
    throw new ArtistConflictError();
  }

  async addSongReference(slug: unknown, mmid: unknown, updatedBy?: string): Promise<ArtistEntity> {
    const artistSlug = ArtistSlugSchema.parse(slug);
    const songId = Number(mmid);
    if (!Number.isSafeInteger(songId) || songId <= 0) {
      throw new Error("Invalid song ID");
    }
    const artist = await this.artists.addSongReference(artistSlug, songId, updatedBy);
    if (!artist) throw new NotFoundError("Artist not found", "ARTIST_NOT_FOUND");
    return artist;
  }

  async getAdminList(input: unknown = {}): Promise<AdminPage<AdminArtistRecord>> {
    const query = AdminListQuerySchema.parse(input);
    return this.artists.listAdmin(query);
  }

  async getAdminCount(): Promise<number> {
    return this.artists.countAdmin();
  }

  async getBySlug(slug: string): Promise<ArtistEntity> {
    const artist = await this.artists.findBySlug(slug);
    if (!artist) {
      throw new NotFoundError(`Artist with slug ${slug} was not found`, "ARTIST_NOT_FOUND");
    }
    return artist;
  }

  /** Resolve an archived URL to one active verified target. No unbounded redirect chains. */
  async getCanonicalProfile(slug: string): Promise<ArtistEntity> {
    const profile = await this.getBySlug(slug);
    if (!profile.mergedInto) return profile;
    const target = await this.getBySlug(profile.mergedInto.slug);
    if (target.id !== profile.mergedInto.artistId || target.mergedInto || target.id === profile.id) {
      throw new NotFoundError("Artist redirect target is invalid", "ARTIST_NOT_FOUND");
    }
    return target;
  }

  async getCatalogue(page: number, limit: number, query = ""): Promise<ArtistCataloguePage> {
    return this.artists.listCatalogue(page, limit, normalizeArtistCatalogueQuery(query));
  }

  async getFirstProfileBySlugs(slugs: string[]): Promise<ArtistEntity | null> {
    return this.artists.findFirstBySlugs(slugs);
  }
}
