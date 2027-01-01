import { z } from "zod";
import { ArtistContentSchema } from "./artist.validation";

export const ARTIST_RESEARCH_FIELDS = [
  "nameMy", "aliases", "type", "musicGenre", "origin", "labels", "members", "biography", "biographyMy",
  "unknownFact", "imageLink", "bannerLink", "socials.facebook", "socials.instagram", "socials.youtube",
  "socials.spotify", "socials.appleMusic",
] as const;
export type ArtistResearchField = typeof ARTIST_RESEARCH_FIELDS[number];

export const ArtistResearchValuesSchema = ArtistContentSchema.pick({
  nameMy: true, aliases: true, type: true, musicGenre: true, origin: true, labels: true, members: true,
  biography: true, biographyMy: true, unknownFact: true, imageLink: true, bannerLink: true, socials: true,
}).partial().strict();

export const ArtistResearchSourceSchema = z.object({
  kind: z.enum(["platform", "official", "editorial", "artist-response", "community"]),
  url: z.string().url().max(2048).refine(value => {
    try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
  }, "Use an HTTP or HTTPS source URL").optional(),
  notes: z.string().trim().max(4000).optional(),
  submissionId: z.string().max(100).optional(),
}).strict().superRefine((source, context) => {
  if (["platform", "official", "editorial"].includes(source.kind) && !source.url) {
    context.addIssue({ code: "custom", path: ["url"], message: "A public source URL is required." });
  }
  if (!source.url && !source.notes && !source.submissionId) {
    context.addIssue({ code: "custom", path: ["notes"], message: "Record the source or evidence of this information." });
  }
});

export type ArtistResearchValues = z.infer<typeof ArtistResearchValuesSchema>;
export type ArtistResearchSource = z.infer<typeof ArtistResearchSourceSchema>;
export const ArtistResearchInputSchema = z.object({
  values: ArtistResearchValuesSchema,
  source: ArtistResearchSourceSchema,
}).strict();

function hasValue(value: unknown) {
  return typeof value === "string" ? !!value.trim() : Array.isArray(value) ? value.length > 0 : false;
}

export function flattenArtistResearchValues(values: ArtistResearchValues): Array<{ field: ArtistResearchField; value: unknown }> {
  return ARTIST_RESEARCH_FIELDS.flatMap(field => {
    const value = field.startsWith("socials.")
      ? values.socials?.[field.slice(8) as keyof NonNullable<ArtistResearchValues["socials"]>]
      : values[field as Exclude<keyof ArtistResearchValues, "socials">];
    return hasValue(value) ? [{ field, value: typeof value === "string" ? value.trim() : value }] : [];
  });
}

/** Revalidate a stored candidate; never treat an arbitrary string as a Mongo update path. */
export function validateArtistResearchValue(field: ArtistResearchField, value: unknown) {
  if (!(ARTIST_RESEARCH_FIELDS as readonly string[]).includes(field)) throw new Error("Unsupported research field.");
  const raw = field.startsWith("socials.") ? { socials: { [field.slice(8)]: value } } : { [field]: value };
  const parsed = flattenArtistResearchValues(ArtistResearchValuesSchema.parse(raw));
  if (parsed.length !== 1 || parsed[0].field !== field) throw new Error("Research value is missing.");
  return parsed[0].value;
}
