import { CreateSongSchema, SongContentSchema, SongIdSchema, SongRevisionSchema } from "./song.validation";
import { CanonicalLyricsRequiredError, SongConflictError, SongArtistResolutionError } from "./song-write.error";
import type { SongEditRecord } from "./song.dto";
import { AdminListQuerySchema } from "@/shared/admin-list";
import type { AdminPage } from "@/shared/admin-list";
import type { AdminSongRecord } from "./song.dto";
import { NotFoundError } from "@/shared/errors/not-found.error";
import { SongEntity } from "../domain/song.types";
import { legacyLyricsFromV2, withCanonicalLyrics } from "../domain/lyrics.compatibility";
import {
  GuessLyricsSong,
  GuessSongRecord,
  RandomSongResult,
  SitemapSongRecord,
  SongCatalogueRecord,
  SongSearchResult,
  SongSummary,
} from "./song.dto";
import { ISongRepository } from "./song.repository";
import { buildLyricsMigrationReport } from "./lyrics-migration.validator";
import type { LyricsMigrationReport } from "../domain/lyrics-migration.types";
import type { LyricsV2 } from "../domain/lyrics-v2.types";
import { sameArtistCredits, type ResolveSongArtists } from "./song-artist-resolution";

export class SongService {
  constructor(private readonly songs: ISongRepository, private readonly resolveArtists: ResolveSongArtists = async () => {
    throw new SongArtistResolutionError("Artist resolution is not configured.");
  }) {}

  async createSong(input: unknown, updatedBy?: string): Promise<SongEntity> {
    const content = this.withCanonicalWriteLyrics(CreateSongSchema.parse(input));
    return this.songs.create({ ...content, artistName: await this.resolveArtists(content.artistName) }, updatedBy);
  }

  async createPublishedSong(
    input: unknown,
    sourceIngestionId: string,
    updatedBy?: string,
  ): Promise<SongEntity> {
    const content = this.withCanonicalWriteLyrics(CreateSongSchema.parse(input));
    return this.songs.createPublished(
      { ...content, artistName: await this.resolveArtists(content.artistName) },
      sourceIngestionId,
      updatedBy,
    );
  }

  async getPublishedByIngestion(sourceIngestionId: string): Promise<SongEntity | null> {
    return this.songs.findBySourceIngestionId(sourceIngestionId);
  }

  async getNextMmid(): Promise<number> {
    return this.songs.nextMmid();
  }

  async getSongForEdit(id: unknown): Promise<SongEditRecord> {
    const song = await this.songs.findForEdit(SongIdSchema.parse(id));
    if (!song) throw new NotFoundError("Song not found", "SONG_NOT_FOUND");
    return song;
  }

  async updateSong(id: unknown, revision: unknown, input: unknown, updatedBy?: string): Promise<SongEntity> {
    const mmid = SongIdSchema.parse(id);
    const expectedRevision = SongRevisionSchema.parse(revision);
    const content = this.withCanonicalWriteLyrics(SongContentSchema.parse(input));
    const current = await this.songs.findForEdit(mmid);
    if (!current) throw new NotFoundError("Song not found", "SONG_NOT_FOUND");
    if (current.revision !== expectedRevision) throw new SongConflictError();
    // Legacy credits may survive an unrelated metadata/lyrics edit unchanged.
    // Any change to the credits requires resolution of the entire list.
    const artistName = sameArtistCredits(current.artistName, content.artistName)
      ? current.artistName : await this.resolveArtists(content.artistName);
    const song = await this.songs.update(mmid, expectedRevision, { ...content, artistName }, updatedBy);
    if (song) return song;
    if (!(await this.songs.findByMmid(mmid))) throw new NotFoundError("Song not found", "SONG_NOT_FOUND");
    throw new SongConflictError();
  }

  private withCanonicalWriteLyrics<T extends { lyricsV2?: LyricsV2 } & Record<string, unknown>>(content: T): T {
    if (!content.lyricsV2) throw new CanonicalLyricsRequiredError();
    return {
      ...content,
      ...legacyLyricsFromV2(content.lyricsV2),
    };
  }

  async getAdminList(input: unknown = {}): Promise<AdminPage<AdminSongRecord>> {
    const query = AdminListQuerySchema.parse(input);
    return this.songs.listAdmin(query);
  }

  async getAdminCount(): Promise<number> {
    return this.songs.countAdmin();
  }

  async getByMmid(mmid: number): Promise<SongEntity> {
    const song = await this.songs.findByMmid(mmid);
    if (!song) {
      throw new NotFoundError(`Song with mmid ${mmid} was not found`, "SONG_NOT_FOUND");
    }
    return song;
  }

  async getSongPage(mmid: number): Promise<SongEntity> {
    return withCanonicalLyrics(await this.getByMmid(mmid));
  }

  async search(query: string): Promise<SongSearchResult[]> {
    return this.songs.searchByTitle(query);
  }

  async getRandomSong(): Promise<RandomSongResult | null> {
    return this.songs.findRandom();
  }

  async getLatestSongs(limit: number = 5): Promise<SongSummary[]> {
    return this.songs.findLatest(limit);
  }

  async getSongsByMmids(mmids: number[]): Promise<SongEntity[]> {
    return this.songs.findByMmids(mmids);
  }

  async getSitemapSongs(): Promise<SitemapSongRecord[]> {
    return this.songs.listForSitemap();
  }

  async getCatalogueSongs(): Promise<SongCatalogueRecord[]> {
    return this.songs.listCatalogue();
  }

  async getGuessLyricsSongs(): Promise<GuessLyricsSong[]> {
    return this.songs.listGuessLyricsSongs();
  }

  async getGuessSongRecords(): Promise<GuessSongRecord[]> {
    return this.songs.listGuessSongRecords();
  }

  async getSongsByArtistName(artistName: string): Promise<SongEntity[]> {
    return (await this.songs.findByArtistName(artistName)).map(withCanonicalLyrics);
  }

  async analyzeLyricsMigration(): Promise<LyricsMigrationReport> {
    return buildLyricsMigrationReport(await this.songs.listLyricsMigrationCandidates());
  }


}
