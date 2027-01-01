import type { ArtistResearchValues } from "./artist-research.validation";

export function researchFormValues(form: FormData): ArtistResearchValues {
  const text = (key: string) => typeof form.get(key) === "string" ? String(form.get(key)).trim() || undefined : undefined;
  const list = (key: string) => text(key)?.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  const socials = Object.fromEntries(["facebook", "instagram", "youtube", "spotify", "appleMusic"]
    .flatMap(key => text(key) ? [[key, text(key)]] : []));
  return {
    nameMy: text("nameMy"), type: text("type"), aliases: list("aliases"), musicGenre: list("musicGenre"),
    origin: list("origin"), labels: list("labels"), members: list("members")?.map(name => ({ name })),
    biography: text("biography"), biographyMy: text("biographyMy"), unknownFact: text("unknownFact"),
    imageLink: text("imageLink"), bannerLink: text("bannerLink"), socials,
  };
}

export function researchSourceFromForm(form: FormData) {
  const get = (name: string) => typeof form.get(name) === "string" ? String(form.get(name)).trim() || undefined : undefined;
  return { kind: get("sourceKind"), url: get("sourceUrl"), notes: get("sourceNotes") };
}
