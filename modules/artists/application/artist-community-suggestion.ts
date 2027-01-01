import { z } from "zod";
import { ArtistSlugSchema } from "./artist.validation";
import { ArtistResearchInputSchema, flattenArtistResearchValues, type ArtistResearchValues } from "./artist-research.validation";
import type { ArtistResearchRecord } from "./artist-research.service";

// Community contributors cannot submit artwork, private contacts, identities,
// reverse references or other structural changes. One factual field per tip.
export const COMMUNITY_ARTIST_FIELDS = ["nameMy","aliases","type","musicGenre","origin","labels","members",
  "biography","biographyMy","unknownFact","socials.facebook","socials.instagram","socials.youtube","socials.spotify","socials.appleMusic"] as const;
export const CommunityArtistSuggestionSchema = z.object({
  field: z.enum(COMMUNITY_ARTIST_FIELDS),
  value: z.string().trim().min(1).max(6000),
  sourceUrl: z.string().trim().url().max(2048).refine(value => {
    try { const url = new URL(value); return ["http:","https:"].includes(url.protocol) && !url.username && !url.password; }
    catch { return false; }
  }),
  context: z.string().trim().max(1000).optional(),
  confirmed: z.literal(true),
}).strict();

export function parseCommunityArtistSuggestion(raw: unknown) {
  const parsed = CommunityArtistSuggestionSchema.parse(raw);
  const list = parsed.value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  const field = parsed.field;
  let values: ArtistResearchValues;
  if (field.startsWith("socials.")) values = { socials: { [field.slice(8)]: parsed.value } };
  else if (field === "members") values = { members: list.map(name => ({ name })) };
  else if (["aliases","musicGenre","origin","labels"].includes(field)) values = { [field]: list };
  else values = { [field]: parsed.value };
  const research = ArtistResearchInputSchema.parse({ values,
    source: { kind: "community", url: parsed.sourceUrl, notes: parsed.context || undefined } });
  if (flattenArtistResearchValues(research.values).length !== 1) throw new Error("Provide exactly one field.");
  return research;
}
type CommunityDependencies = {
  quota: () => Promise<boolean>;
  stage: (slug: string, input: unknown, actor: string) => Promise<ArtistResearchRecord[]>;
};
export class ArtistCommunitySuggestionService {
  constructor(private readonly dependencies: CommunityDependencies) {}
  async submit(rawSlug: unknown, raw: unknown) {
    const slug = ArtistSlugSchema.parse(rawSlug);
    const input = parseCommunityArtistSuggestion(raw);
    if (!await this.dependencies.quota()) return { accepted: false as const, reason: "rate-limit" as const };
    // No claimed identity is trusted. Public evidence is necessary but not proof.
    await this.dependencies.stage(slug, input, "community");
    return { accepted: true as const };
  }
}
