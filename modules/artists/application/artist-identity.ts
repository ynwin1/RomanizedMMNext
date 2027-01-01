import { createHash } from "node:crypto";
import { artistIdentityNames, normalizeArtistName } from "../domain/artist-name";

export type ArtistIdentity = {
  id: string;
  name: string;
  slug: string;
  nameMy?: string;
  aliases?: string[];
};

export function findArtistIdentityMatches(artists: readonly ArtistIdentity[], name: string) {
  const normalized = normalizeArtistName(name);
  return normalized ? artists.filter(artist => artistIdentityNames(artist).includes(normalized)) : [];
}

export function searchArtistIdentities(artists: readonly ArtistIdentity[], query: string) {
  const normalized = normalizeArtistName(query);
  if (!normalized) return [];
  const exact = findArtistIdentityMatches(artists, query);
  const byId = new Set(exact.map(artist => artist.id));
  return [...exact, ...artists.filter(artist => !byId.has(artist.id) &&
    [...artistIdentityNames(artist), normalizeArtistName(artist.slug)].some(name => name.includes(normalized)))]
    .slice(0, 8);
}

export function planMinimalArtist(artists: readonly ArtistIdentity[], rawName: string) {
  const name = rawName.trim();
  const existing = findArtistIdentityMatches(artists, name);
  if (existing.length > 1) throw new Error("Multiple profiles match this name. Select the correct artist.");
  if (existing.length === 1) return { kind: "existing" as const, artist: existing[0] };
  const base = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120).replace(/-+$/, "");
  const reserved = new Set(artists.map(artist => artist.slug));
  const suffix = createHash("sha256").update(normalizeArtistName(name)).digest("hex").slice(0, 16);
  const slug = base && !reserved.has(base) ? base : `${base || "artist"}-${suffix}`;
  if (reserved.has(slug)) throw new Error("The suggested slug is already in use. Review existing artists.");
  return { kind: "create" as const, artist: { name, slug } };
}
