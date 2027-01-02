import { createHash } from "node:crypto";
import { buildArtistHealth, loadArtistHealthSnapshot, type AuditArtist, type AuditSong } from "./artist-health";
import { normalizeArtistName } from "../../artists/domain/artist-name";

import { parsedCredit } from "./artist-association";
import type { SongArtist } from "../../songs/domain/song.types";
import { ARTIST_BACKFILL_BATCH_LIMIT, ARTIST_BACKFILL_SONG_LIMIT } from "./artist-backfill.constants";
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
  const songsById = new Map<number, AuditSong | null>();
  const conflictingNames = new Set<string>();
  for (const song of songs) {
    if (typeof song.mmid === "number") songsById.set(song.mmid, songsById.has(song.mmid) ? null : song);
    if (Array.isArray(song.artistName)) for (const value of song.artistName) {
      const credit = parsedCredit(value);
      if (credit && (credit.slug || credit.artistId)) conflictingNames.add(normalizeArtistName(credit.name));
    }
  }
  const candidates = unmatched.map(group => {
    const normalized = normalizeArtistName(group.name);
    const base = slugBase(group.name);
    const suffix = hash(normalized).slice(0, 16);
    const slug = base && !reserved.has(base) && bases.get(base) === 1 ? base : `${base || "artist"}-${suffix}`;
    const links: BackfillSongLink[] = [];
    for (const ref of group.songs) {
      const song = ref.mmid === null ? null : songsById.get(ref.mmid);
      const revision = song?.revision ?? 0;
      if (!song || ref.mmid === null || !Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(song.artistName)) continue;
      const credits = song.artistName.map(parsedCredit);
      if (credits.some(credit => !credit)) continue;
      const before = credits as SongArtist[];
      const matching = before.flatMap((credit, index) => normalizeArtistName(credit.name) === normalized ? [index] : []);
      if (matching.length !== 1 || before[matching[0]].slug || before[matching[0]].artistId) continue;
      links.push({ mmid: ref.mmid, revision, before, index: matching[0] });
    }
    const reason = manualReason(group.name) || (reserved.has(slug) ? "Suggested slug is already in use." : undefined)
      || (conflictingNames.has(normalized) ? "This name also has an existing identity reference." : undefined)
      || (links.length !== group.songs.length || links.length !== group.count ? "Some song credits need individual review." : undefined)
      || (links.length > ARTIST_BACKFILL_SONG_LIMIT ? "Too many songs for one safe batch." : undefined);
    const key = hash(JSON.stringify([normalized, group.name, slug, group.count, group.songs, links]));
    return { key, name: group.name, slug, songs: group.songs, links, reason };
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

export type BackfillSongLink = { mmid: number; revision: number; before: SongArtist[]; index: number };
export type BackfillCandidate = ReturnType<typeof buildArtistBackfillPlan>["candidates"][number];
export type ArtistBackfillResult = {
  message: string;
  created: Array<{ name: string; slug: string }>;
  linkedSongs: number;
};

export async function applyArtistBackfill(dependencies: {
  authorize: () => Promise<{ userId: string }>;
  listArtists: (limit: number) => Promise<AuditArtist[]>;
  listSongs: (limit: number) => Promise<AuditSong[]>;
  commit: (candidates: BackfillCandidate[], actor: string) => Promise<void>;
}, input: { selected: unknown[]; confirmed: boolean }): Promise<ArtistBackfillResult> {
  const principal = await dependencies.authorize();
  const empty = { created: [], linkedSongs: 0 };
  if (!input.confirmed || !input.selected.length || input.selected.length > ARTIST_BACKFILL_BATCH_LIMIT ||
      !input.selected.every((key): key is string => typeof key === "string" && /^[a-f0-9]{64}$/.test(key)) ||
      new Set(input.selected).size !== input.selected.length) {
    return { ...empty, message: "Select and confirm missing artists to create." };
  }
  const plan = await loadArtistBackfill({ ...dependencies, authorize: async () => principal });
  const byKey = new Map(plan.candidates.map(candidate => [candidate.key, candidate]));
  const selected = input.selected.map(key => byKey.get(key));
  if (selected.some(row => !row || row.reason)) return { ...empty, message: "The list changed. Refresh and select again." };
  const rows = selected as BackfillCandidate[];
  const linkedSongs = new Set(rows.flatMap(row => row.links.map(link => link.mmid))).size;
  if (linkedSongs > ARTIST_BACKFILL_SONG_LIMIT) return { ...empty, message: "Select fewer artists to keep the batch within 250 songs." };
  await dependencies.commit(rows, principal.userId);
  return {
    created: rows.map(({ name, slug }) => ({ name, slug })),
    linkedSongs,
    message: `Created ${rows.length} artist profiles and linked ${linkedSongs} songs.`,
  };
}
