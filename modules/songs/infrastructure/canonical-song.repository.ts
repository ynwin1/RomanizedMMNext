import type { ClientSession } from "mongoose";
import { withCatalogueTransaction } from "@/infrastructure/database/catalogue-transaction";
import { readArtistLinkProfiles, updateArtistSongLink } from "@/modules/artists";
import type { SongArtist, SongEntity } from "../domain/song.types";
import type { CreateSongInput, SongContentInput } from "../application/song.validation";
import { collectLinkedArtistIds, planArtistSongLinks } from "../application/song-artist-links";
import { sameArtistCredits } from "../application/song-artist-resolution";
import { MongoSongRepository } from "./song.repository";

type Dependencies = {
  transaction: typeof withCatalogueTransaction;
  readProfiles: typeof readArtistLinkProfiles;
  link: typeof updateArtistSongLink;
};

export class MongoCanonicalSongRepository extends MongoSongRepository {
  constructor(private readonly dependencies: Dependencies = {
    transaction: withCatalogueTransaction, readProfiles: readArtistLinkProfiles, link: updateArtistSongLink,
  }) { super(); }

  private async saveWithLinks(previous: readonly SongArtist[], next: readonly SongArtist[], mmid: number,
    actor: string | undefined, session: ClientSession, write: (credits: SongArtist[]) => Promise<SongEntity | null>) {
    const profiles = await this.dependencies.readProfiles(collectLinkedArtistIds([...previous, ...next]), session);
    const plan = planArtistSongLinks(previous, next, profiles);
    const song = await write(plan.credits);
    if (!song) return null;
    for (const profile of plan.add) await this.dependencies.link(profile, mmid, "add", actor, session);
    for (const profile of plan.remove) await this.dependencies.link(profile, mmid, "remove", actor, session);
    return song;
  }

  override async create(input: CreateSongInput, actor?: string): Promise<SongEntity> {
    return this.dependencies.transaction(async session => {
      const song = await this.saveWithLinks([], input.artistName, input.mmid, actor, session,
        credits => super.create({ ...input, artistName: credits }, actor, session));
      if (!song) throw new Error("Song creation returned no record.");
      return song;
    });
  }

  override async createPublished(input: CreateSongInput, ingestionId: string, actor?: string): Promise<SongEntity> {
    return this.dependencies.transaction(async session => {
      const song = await this.saveWithLinks([], input.artistName, input.mmid, actor, session,
        credits => super.createPublished({ ...input, artistName: credits }, ingestionId, actor, session));
      if (!song) throw new Error("Song publication returned no record.");
      return song;
    });
  }

  override async update(mmid: number, revision: number, input: SongContentInput, actor?: string): Promise<SongEntity | null> {
    const before = await super.findForEdit(mmid);
    if (!before || before.revision !== revision) return null;
    if (sameArtistCredits(before.artistName, input.artistName)) {
      // No artist mutation: a normal revision-guarded song update is sufficient.
      return super.update(mmid, revision, { ...input, artistName: before.artistName }, actor);
    }
    return this.dependencies.transaction(async session => {
      const current = await super.findForEdit(mmid, session);
      if (!current || current.revision !== revision) return null;
      return this.saveWithLinks(current.artistName, input.artistName, mmid, actor, session,
        credits => super.update(mmid, revision, { ...input, artistName: credits }, actor, session));
    });
  }
}
