import { createHash } from "node:crypto";
import type { ArtistEditRecord } from "../../artists/application/artist.dto";
import { normalizeArtistName } from "../../artists/domain/artist-name";
import type { AuditSong } from "./artist-health";

type MergeCredit = { name: string; slug?: string; artistId?: string };
type SongChange = { mmid: number; title: string; before: MergeCredit[]; after: MergeCredit[] };

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const validCredit = (value: unknown): value is MergeCredit => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const credit = value as Record<string, unknown>;
  return typeof credit.name === "string" && !!credit.name.trim() &&
    (credit.slug == null || typeof credit.slug === "string") &&
    (credit.artistId == null || typeof credit.artistId === "string");
};
const hasSlug = (value: unknown, slug: string) => !!value && typeof value === "object" && (value as { slug?: unknown }).slug === slug;

function mergeAliases(source: ArtistEditRecord, target: ArtistEditRecord) {
  const known = new Set([target.name, target.nameMy].map(normalizeArtistName).filter(Boolean));
  const aliases: string[] = [];
  for (const value of [...(target.aliases ?? []), source.name, source.nameMy, ...(source.aliases ?? [])]) {
    const name = typeof value === "string" ? value.trim() : "";
    const normalized = normalizeArtistName(name);
    if (!normalized || known.has(normalized)) continue;
    known.add(normalized);
    aliases.push(name);
  }
  return aliases;
}

function isPresent(value: unknown) {
  if (typeof value === "string") return !!value.trim();
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") return Object.values(value).some(item => item != null && item !== "");
  return value != null;
}

const metadataKeys = ["imageLink", "bannerLink", "biography", "biographyMy", "unknownFact", "type", "members", "origin", "labels", "musicGenre", "socials"] as const;

/** Read-only plan. Preserve credited display names and all unrelated song credits.
 *  This preview is not permission to mutate the catalogue or proof of identity. */
export function buildArtistMergePlan(source: ArtistEditRecord, target: ArtistEditRecord, songs: readonly AuditSong[]) {
  if (!source.id || !target.id || source.id === target.id || source.slug === target.slug ||
      !slugPattern.test(source.slug) || !slugPattern.test(target.slug)) throw new Error("Choose two distinct existing artist profiles.");
  const blockers: string[] = [];
  const warnings: string[] = [];
  const changes: SongChange[] = [];
  const targetForward = new Set<number>();
  const creditedNames: string[] = [];
  const songIds = new Set<number>();
  const seen = new Set<number>();
  for (const song of songs) {
    if (validId(song.mmid)) songIds.add(song.mmid);
    const credits = Array.isArray(song.artistName) ? song.artistName : [];
    const hasSource = credits.some(credit => hasSlug(credit, source.slug));
    const hasTarget = credits.some(credit => hasSlug(credit, target.slug));
    if (hasTarget && validId(song.mmid)) targetForward.add(song.mmid);
    if (!hasSource) continue;
    if (!validId(song.mmid) || credits.some(credit => !validCredit(credit)) || seen.has(song.mmid)) {
      blockers.push(`Malformed or repeated source-linked song ID: ${String(song.mmid ?? "missing")}.`);
      continue;
    }
    seen.add(song.mmid);
    const typed = credits as MergeCredit[];
    if (typed.some(credit => (credit.slug === source.slug && credit.artistId && credit.artistId !== source.id) ||
        (credit.slug === target.slug && credit.artistId && credit.artistId !== target.id))) {
      blockers.push(`Conflicting artist ID in song ${song.mmid}.`);
      continue;
    }
    targetForward.add(song.mmid);
    const after: MergeCredit[] = [];
    let seenMerged = false;
    for (const credit of typed) {
      const merged = credit.slug === source.slug || credit.slug === target.slug;
      if (merged) {
        creditedNames.push(credit.name);
        if (seenMerged) continue;
        seenMerged = true;
        // Preserve credited name and any current/future fields, update only identity.
        after.push({ ...credit, slug: target.slug, ...(/^[a-f0-9]{24}$/i.test(target.id) ? {artistId: target.id} : {}) });
      } else after.push({ ...credit });
    }
    changes.push({ mmid: song.mmid, title: typeof song.songName === "string" ? song.songName : "(Missing song title)", before: typed.map(credit => ({ ...credit })), after });
  }
  const aliases = mergeAliases(source, target);
  const confirmedNames = new Set([target.name, target.nameMy, ...aliases].map(normalizeArtistName).filter(Boolean));
  const unmatchedCreditNames = [...new Set(creditedNames.filter(name => !confirmedNames.has(normalizeArtistName(name))))];
  if (unmatchedCreditNames.length) warnings.push(`Unrecognized credited spellings: ${unmatchedCreditNames.join(", ")}. These will not become aliases automatically; review the song credits.`);
  if (aliases.length > 50 || aliases.some(name => name.length > 500)) blockers.push("The combined alias list exceeds supported limits.");
  const storedSource = Array.isArray(source.songs) ? source.songs : [];
  const storedTarget = Array.isArray(target.songs) ? target.songs : [];
  const stored = [...new Set([...storedSource, ...storedTarget])];
  const stale = stored.filter(mmid => !validId(mmid) || !songIds.has(mmid));
  if (stale.length) warnings.push(`${stale.length} stored song IDs are stale or malformed; keep the source record archived and review separately.`);
  const targetSongs = [...new Set([...stored.filter(mmid => validId(mmid) && songIds.has(mmid)), ...targetForward])].sort((a,b) => a-b);
  if (targetSongs.length > 5000) blockers.push("The combined song list exceeds the current supported limit.");
  const metadata = metadataKeys.flatMap<{ field: typeof metadataKeys[number]; status: "source-only" | "different" }>(field => {
    const a = source[field], b = target[field];
    if (!isPresent(a)) return [];
    if (!isPresent(b)) return [{ field, status: "source-only" as const }];
    return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ field, status: "different" as const }];
  });
  if (metadata.length) warnings.push("Source biography, artwork and other metadata will not overwrite the chosen target. Review source-only and differing fields before an eventual merge.");
  if (source.likes > 0) warnings.push("Legacy likes are not a verified user-favorite count. They are not automatically combined.");
  const fingerprint = createHash("sha256").update(JSON.stringify([
    source.id, source.revision, target.id, target.revision, source.slug, target.slug, aliases, targetSongs, changes, metadata,
  ])).digest("hex");
  return {
    source: { id: source.id, slug: source.slug, name: source.name, revision: source.revision },
    target: { id: target.id, slug: target.slug, name: target.name, revision: target.revision },
    aliases, targetSongs, changes, metadata, warnings, blockers, fingerprint,
  };
}
