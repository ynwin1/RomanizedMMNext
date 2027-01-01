import { createHash } from "node:crypto";
import type { ArtistEditRecord } from "../../artists/application/artist.dto";
import { normalizeArtistName } from "../../artists/domain/artist-name";
import type { AuditSong } from "./artist-health";

type MergeCredit = { name: string; slug?: string; artistId?: string };
type SongChange = { mmid: number; title: string; revision: number; before: MergeCredit[]; after: MergeCredit[] };
export const ARTIST_MERGE_SONG_LIMIT = 50;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const validCredit = (value: unknown): value is MergeCredit => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const credit = value as Record<string, unknown>;
  return Object.keys(credit).every(key => ["name", "slug", "artistId"].includes(key)) && typeof credit.name === "string" && !!credit.name.trim() &&
    (credit.slug == null || typeof credit.slug === "string") &&
    (credit.artistId == null || typeof credit.artistId === "string");
};
const hasId = (value: unknown, id: string) => !!value && typeof value === "object" && (value as { artistId?: unknown }).artistId === id;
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
export function buildArtistMergePlan(source: ArtistEditRecord, target: ArtistEditRecord, songs: readonly AuditSong[], sourceHasRedirects = false) {
  if (!source.id || !target.id || source.id === target.id || source.slug === target.slug ||
      !slugPattern.test(source.slug) || !slugPattern.test(target.slug)) throw new Error("Choose two distinct existing artist profiles.");
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (source.mergedInto || target.mergedInto) blockers.push("Both profiles must be active. Archived identities cannot be merged again.");
  if (sourceHasRedirects) blockers.push("The source is already a canonical redirect target. Keep it as the target to avoid redirect chains.");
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
    // Refuse partial or contradictory identity links, including ID-only links.
    if (credits.some(credit => (hasId(credit, source.id) && !hasSlug(credit, source.slug)) ||
        (hasId(credit, target.id) && !hasSlug(credit, target.slug)) ||
        (hasSlug(credit, target.slug) && validCredit(credit) && credit.artistId && credit.artistId !== target.id))) {
      blockers.push(`Conflicting artist identity in song ${String(song.mmid)}.`);
      continue;
    }
    if (hasTarget && validId(song.mmid)) targetForward.add(song.mmid);
    if (!hasSource) continue;
    if (!validId(song.mmid) || !Number.isSafeInteger(song.revision ?? 0) || (song.revision ?? 0) < 0 || credits.some(credit => !validCredit(credit)) || seen.has(song.mmid)) {
      blockers.push(`Malformed or repeated source-linked song ID: ${String(song.mmid ?? "missing")}.`);
      continue;
    }
    seen.add(song.mmid);
    const typed = (credits as MergeCredit[]).map(credit => ({ name: credit.name,
      ...(credit.slug ? { slug: credit.slug } : {}), ...(credit.artistId ? { artistId: credit.artistId } : {}) }));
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
    changes.push({ mmid: song.mmid, revision: song.revision ?? 0, title: typeof song.songName === "string" ? song.songName : "(Missing song title)", before: typed.map(credit => ({ ...credit })), after });
  }
  const aliases = mergeAliases(source, target);
  const confirmedNames = new Set([target.name, target.nameMy, ...aliases].map(normalizeArtistName).filter(Boolean));
  const unmatchedCreditNames = [...new Set(creditedNames.filter(name => !confirmedNames.has(normalizeArtistName(name))))];
  if (unmatchedCreditNames.length) {
    const message = `Unrecognized credited spellings: ${unmatchedCreditNames.join(", ")}. Review the song credits or verified aliases first.`;
    warnings.push(message);
    blockers.push("Unrecognized credited spellings must be reviewed before merging.");
  }
  if (changes.length > ARTIST_MERGE_SONG_LIMIT) blockers.push(`More than ${ARTIST_MERGE_SONG_LIMIT} songs are affected; a larger migration requires separate review.`);
  if (aliases.length > 50 || aliases.some(name => name.length > 500)) blockers.push("The combined alias list exceeds supported limits.");
  const storedSource = Array.isArray(source.songs) ? source.songs : [];
  const storedTarget = Array.isArray(target.songs) ? target.songs : [];
  const stored = [...new Set([...storedSource, ...storedTarget])];
  const stale = stored.filter(mmid => !validId(mmid) || !songIds.has(mmid));
  if (stale.length) warnings.push(`${stale.length} stored song IDs are stale or malformed; keep the source record archived and review separately.`);
  const unverifiedSource = storedSource.filter(mmid => validId(mmid) && !targetForward.has(mmid));
  if (unverifiedSource.length) warnings.push(`${unverifiedSource.length} source-only reverse references are not backed by an explicit credit; they stay with the archived record instead of transferring.`);
  if (storedTarget.some(mmid => !validId(mmid))) blockers.push("Malformed target song references must be reviewed before merging.");
  // Preserve the target's pre-existing references, transfer only explicit forward links.
  const targetSongs = [...new Set([...storedTarget.filter(validId), ...targetForward])].sort((a,b) => a-b);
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
    source.id, source.revision, target.id, target.revision, source.slug, target.slug, aliases, targetSongs, changes, metadata, blockers, warnings,
  ])).digest("hex");
  return {
    source: { id: source.id, slug: source.slug, name: source.name, revision: source.revision },
    target: { id: target.id, slug: target.slug, name: target.name, revision: target.revision },
    aliases, targetSongs, changes, metadata, warnings, blockers, fingerprint,
  };
}


export type ArtistMergePlan = ReturnType<typeof buildArtistMergePlan>;

export async function applyArtistMerge(deps: {
  authorize: () => Promise<{ userId: string }>;
  preview: (source: string, target: string) => Promise<ArtistMergePlan>;
  commit: (plan: ArtistMergePlan, actor: string) => Promise<void>;
}, input: { source: unknown; target: unknown; fingerprint: unknown; confirmed: boolean }) {
  const principal = await deps.authorize();
  if (!input.confirmed || typeof input.source !== "string" || typeof input.target !== "string" ||
      input.source === input.target || input.source.length > 200 || input.target.length > 200 ||
      !slugPattern.test(input.source) || !slugPattern.test(input.target) ||
      typeof input.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(input.fingerprint)) {
    return { merged: false, message: "Choose distinct profiles, preview and explicitly confirm the merge." };
  }
  const plan = await deps.preview(input.source, input.target);
  if (plan.fingerprint !== input.fingerprint || plan.source.slug !== input.source || plan.target.slug !== input.target) {
    return { merged: false, message: "Preview changed. Review it again before merging." };
  }
  if (plan.blockers.length || !/^[a-f0-9]{24}$/i.test(plan.source.id) || !/^[a-f0-9]{24}$/i.test(plan.target.id)) {
    return { merged: false, message: "Resolve all merge blockers before applying." };
  }
  await deps.commit(plan, principal.userId);
  return { merged: true, message: `Archived ${plan.source.name}; ${plan.changes.length} song credit lists updated to ${plan.target.name}.` };
}
