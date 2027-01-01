import { createHash } from "node:crypto";
import { buildArtistHealth, loadArtistHealthSnapshot, type AuditArtist, type AuditSong } from "./artist-health";
import { normalizeArtistName } from "../../artists/domain/artist-name";

import { ARTIST_BACKFILL_BATCH_LIMIT } from "./artist-backfill.constants";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function slugBase(name: string): string {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120).replace(/-+$/, "");
}

// Composite-looking credits are not split or created in bulk. A real band can
// contain these separators; flag it for individual review rather than guessing.
function manualReason(name: string) {
  if (name.length > 500) return "Name exceeds the supported length.";
  if (/[,&/;]|\b(?:feat\.?|ft\.?|featuring|with|and)\b/iu.test(name)) return "Possible collaboration or composite credit.";
  return undefined;
}

export function buildArtistBackfillPlan(artists: readonly AuditArtist[], songs: readonly AuditSong[]) {
  const report = buildArtistHealth(artists, songs);
  const unmatched = report.creditGroups.filter(group => group.kind === "missing-profile-candidate");
  const reserved = new Set(artists.flatMap(artist => typeof artist.slug === "string" ? [artist.slug] : []));
  const bases = new Map<string, number>();
  for (const group of unmatched) {
    const base = slugBase(group.name);
    if (base) bases.set(base, (bases.get(base) ?? 0) + 1);
  }
  const candidates = unmatched.map(group => {
    const normalized = normalizeArtistName(group.name);
    const base = slugBase(group.name);
    const suffix = hash(normalized).slice(0, 16);
    const slug = base && !reserved.has(base) && bases.get(base) === 1 ? base : `${base || "artist"}-${suffix}`;
    const reason = manualReason(group.name) || (reserved.has(slug) ? "Suggested slug is already in use." : undefined)
      || (group.songs.some(song => song.mmid === null) ? "One or more source song IDs are malformed." : undefined);
    // Bind to the reviewed evidence. A changed credit set or suggested slug
    // invalidates this selection and requires a new preview.
    const key = hash(JSON.stringify([normalized, group.name, slug, group.count, group.songs]));
    return { key, name: group.name, slug, occurrences: group.count, songs: group.songs, reason };
  });
  return {
    candidates,
    matchingProfileGroups: report.creditGroups.filter(group => group.kind === "name-only-match").length,
    manualCreditGroups: report.creditGroups.filter(group => ["ambiguous-name", "broken-slug", "ambiguous-slug", "name-mismatch", "invalid-credit", "duplicate-credit", "identity-mismatch", "missing-artist-id"].includes(group.kind)).length,
  };
}

export async function loadArtistBackfill(dependencies: Parameters<typeof loadArtistHealthSnapshot>[0]) {
  const { artists, songs } = await loadArtistHealthSnapshot(dependencies);
  return buildArtistBackfillPlan(artists, songs);
}

export type ArtistBackfillResult = {
  message: string;
  created: Array<{ name: string; slug: string }>;
  skipped: number;
  failed: number;
};

/** Only explicitly selected, still-valid candidates can create basic profiles.
 *  No song credits/artist song lists are altered in this phase. */
export async function applyArtistBackfill(dependencies: {
  authorize: () => Promise<{ userId: string }>;
  listArtists: (limit: number) => Promise<AuditArtist[]>;
  listSongs: (limit: number) => Promise<AuditSong[]>;
  create: (input: { name: string; slug: string }, actor: string) => Promise<unknown>;
  logFailure: (error: unknown) => void;
}, input: { selected: unknown[]; confirmed: boolean }): Promise<ArtistBackfillResult> {
  const principal = await dependencies.authorize();
  const empty = { created: [], skipped: 0, failed: 0 };
  if (!input.confirmed || !input.selected.length || input.selected.length > ARTIST_BACKFILL_BATCH_LIMIT ||
      !input.selected.every((key): key is string => typeof key === "string" && /^[a-f0-9]{64}$/.test(key)) ||
      new Set(input.selected).size !== input.selected.length) {
    return { ...empty, message: `Confirm and select between 1 and ${ARTIST_BACKFILL_BATCH_LIMIT} distinct candidate profiles.` };
  }
  const plan = await loadArtistBackfill({ ...dependencies, authorize: async () => principal });
  const byKey = new Map(plan.candidates.map(candidate => [candidate.key, candidate]));
  const result: ArtistBackfillResult = { ...empty, message: "" };
  for (const key of input.selected) {
    const candidate = byKey.get(key);
    if (!candidate || candidate.reason) { result.skipped++; continue; }
    try {
      await dependencies.create({ name: candidate.name, slug: candidate.slug }, principal.userId);
      result.created.push({ name: candidate.name, slug: candidate.slug });
    } catch (error) {
      // Another admin may have created the profile/slug since the fresh preview.
      // Continue independent candidates; a retry requires a refreshed plan.
      dependencies.logFailure(error);
      result.failed++;
    }
  }
  result.message = `Created ${result.created.length}; skipped ${result.skipped} stale/manual-review selections; failed ${result.failed}. Refresh the preview before retrying. Song credits are not modified yet.`;
  return result;
}
