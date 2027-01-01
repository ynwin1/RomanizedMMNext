import { createHash } from "node:crypto";
import type { ArtistEditRecord } from "./artist.dto";
import { ArtistSlugSchema } from "./artist.validation";
import { ArtistResearchInputSchema, flattenArtistResearchValues, type ArtistResearchSource, type ArtistResearchField } from "./artist-research.validation";

export type ArtistResearchStatus = "pending" | "accepted" | "rejected";
export type ArtistResearchRecord = {
  id: string; artistId: string; artistSlug: string; artistName: string; baseRevision: number;
  field: ArtistResearchField; value: unknown; source: ArtistResearchSource; status: ArtistResearchStatus;
  createdBy: string; createdAt: Date; reviewedBy?: string; reviewedAt?: Date; reviewNote?: string;
  previousValue?: unknown;
};

export type ResearchCandidate = Omit<ArtistResearchRecord, "id" | "status" | "createdAt"> & { fingerprint: string };

type ResearchDependencies = {
  getArtist: (slug: string) => Promise<ArtistEditRecord>;
  stageCandidate: (candidate: ResearchCandidate) => Promise<ArtistResearchRecord>;
  listForArtist: (artistId: string) => Promise<ArtistResearchRecord[]>;
};

export function researchFingerprint(artistId: string, field: ArtistResearchField, value: unknown, source: ArtistResearchSource) {
  return createHash("sha256").update(JSON.stringify([artistId, field, value, source.kind, source.url ?? "", source.notes ?? "", source.submissionId ?? ""])).digest("hex");
}

export class ArtistResearchService {
  constructor(private readonly dependencies: ResearchDependencies) {}

  async stage(artistSlug: unknown, input: unknown, actor: string) {
    const slug = ArtistSlugSchema.parse(artistSlug);
    if (typeof actor !== "string" || !actor.trim() || actor.length > 200) throw new Error("A submitter is required.");
    const parsed = ArtistResearchInputSchema.parse(input);
    const proposals = flattenArtistResearchValues(parsed.values);
    if (!proposals.length) throw new Error("Supply at least one factual artist field.");
    const artist = await this.dependencies.getArtist(slug);
    if (artist.mergedInto || !/^[a-f0-9]{24}$/i.test(artist.id)) throw new Error("Only an active artist can receive research candidates.");
    const results: ArtistResearchRecord[] = [];
    // Each candidate is deduplicated at the database. Retrying a partial capture
    // is safe and never overwrites prior review decisions.
    for (const proposal of proposals) {
      results.push(await this.dependencies.stageCandidate({
        artistId: artist.id, artistSlug: artist.slug, artistName: artist.name, baseRevision: artist.revision,
        field: proposal.field, value: proposal.value, source: parsed.source, createdBy: actor,
        fingerprint: researchFingerprint(artist.id, proposal.field, proposal.value, parsed.source),
      }));
    }
    return results;
  }

  async listForArtist(artistSlug: unknown) {
    const artist = await this.dependencies.getArtist(ArtistSlugSchema.parse(artistSlug));
    return this.dependencies.listForArtist(artist.id);
  }
}
