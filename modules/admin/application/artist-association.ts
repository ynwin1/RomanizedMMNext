import { createHash } from "node:crypto";
import { artistIdentityNames, normalizeArtistName } from "../../artists/domain/artist-name";
import type { SongArtist } from "../../songs/domain/song.types";
import { loadArtistHealthSnapshot, type AuditArtist, type AuditSong } from "./artist-health";
import { ARTIST_ASSOCIATION_BATCH_LIMIT } from "./artist-association.constants";

const idPattern = /^[a-f0-9]{24}$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validInt = (value: unknown, min = 0): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min;

type ProfileTarget = { id: string; slug: string; name: string; revision: number };
type RepairArtist = ProfileTarget & { missingReverse: boolean };
export type ArtistAssociationCandidate = {
  key: string;
  mmid: number;
  title: string;
  revision: number;
  before: SongArtist[];
  after: SongArtist[];
  artists: RepairArtist[];
};
export type ArtistAssociationBatch = { songs: ArtistAssociationCandidate[]; artists: Array<ProfileTarget & { mmids: number[] }> };

export function parsedCredit(value: unknown): SongArtist | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !["name", "slug", "artistId"].includes(key)) || typeof row.name !== "string" || !row.name.trim()) return null;
  if (row.slug != null && typeof row.slug !== "string") return null;
  if (row.artistId != null && typeof row.artistId !== "string") return null;
  return { name: row.name, ...(row.slug ? {slug: row.slug as string} : {}), ...(row.artistId ? {artistId: row.artistId as string} : {}) };
}

function append(map: Map<string, AuditArtist[]>, key: string, artist: AuditArtist) {
  const existing = map.get(key);
  if (existing) existing.push(artist);
  else map.set(key, [artist]);
}

function targetFor(artist: AuditArtist | undefined): ProfileTarget | undefined {
  return artist && idPattern.test(artist.id) && typeof artist.slug === "string" && slugPattern.test(artist.slug) &&
    typeof artist.name === "string" && !!artist.name.trim() && validInt(artist.revision ?? 0)
    ? { id: artist.id, slug: artist.slug, name: artist.name, revision: artist.revision ?? 0 } : undefined;
}

/** Do not infer identity from fuzzy names or override a broken/conflicting slug.
 *  A unique exact name is only a proposal, never an automatic link. */
export function buildArtistAssociationPlan(artists: readonly AuditArtist[], songs: readonly AuditSong[]) {
  const bySlug = new Map<string, AuditArtist[]>();
  const byName = new Map<string, AuditArtist[]>();
  for (const artist of artists) {
    if (typeof artist.slug === "string") append(bySlug, artist.slug, artist);
    for (const name of artistIdentityNames(artist)) append(byName, name, artist);
  }
  const candidates: ArtistAssociationCandidate[] = [];
  let manualSongs = 0, cleanSongs = 0;
  for (const song of songs) {
    if (!validInt(song.mmid, 1) || !validInt(song.revision ?? 0) || !Array.isArray(song.artistName) || !song.artistName.length) { manualSongs++; continue; }
    const mmid = song.mmid;
    const credits = song.artistName.map(parsedCredit);
    if (credits.some(credit => credit === null)) { manualSongs++; continue; }
    const before = credits as SongArtist[];
    const after: SongArtist[] = [];
    const resolved = new Map<string, RepairArtist>();
    let blocked = false;
    for (const credit of before) {
      const matches = credit.slug ? bySlug.get(credit.slug) ?? [] : byName.get(normalizeArtistName(credit.name)) ?? [];
      const artist = matches.length === 1 ? matches[0] : undefined;
      const target = targetFor(artist);
      // Require both known spelling and an internally consistent canonical identity.
      if (!target || !artist || !artistIdentityNames(artist).includes(normalizeArtistName(credit.name)) ||
          (credit.artistId && credit.artistId !== target.id) || resolved.has(target.id) ||
          (artist.songs !== undefined && !Array.isArray(artist.songs)) ||
          (Array.isArray(artist.songs) && artist.songs.length >= 5000 && !artist.songs.includes(mmid))) { blocked = true; break; }
      resolved.set(target.id, { ...target, missingReverse: !Array.isArray(artist.songs) || !artist.songs.includes(mmid) });
      after.push({ name: credit.name, slug: target.slug, artistId: target.id });
    }
    // Intentionally refuse mixed or duplicate unresolved songs; manual review
    // is safer than a partial migration that could conceal identity ambiguity.
    if (blocked) { manualSongs++; continue; }
    const profileRefs = [...resolved.values()];
    if (JSON.stringify(before) === JSON.stringify(after) && !profileRefs.some(ref => ref.missingReverse)) { cleanSongs++; continue; }
    const revision = song.revision ?? 0;
    const key = createHash("sha256").update(JSON.stringify([mmid, revision, before, after, profileRefs])).digest("hex");
    candidates.push({ key, mmid, title: typeof song.songName === "string" ? song.songName : "(Missing song title)", revision, before, after, artists: profileRefs });
  }
  return { candidates, manualSongs, cleanSongs, totalSongs: songs.length };
}

export function buildAssociationBatch(rows: ArtistAssociationCandidate[]): ArtistAssociationBatch {
  const profiles = new Map<string, ProfileTarget & { mmids: number[] }>();
  for (const row of rows) for (const artist of row.artists) {
    const current = profiles.get(artist.id);
    if (current) {
      if (current.slug !== artist.slug || current.revision !== artist.revision) throw new Error("Conflicting profile revisions");
      if (artist.missingReverse && !current.mmids.includes(row.mmid)) current.mmids.push(row.mmid);
    } else profiles.set(artist.id, { id: artist.id, slug: artist.slug, name: artist.name, revision: artist.revision, mmids: artist.missingReverse ? [row.mmid] : [] });
  }
  return { songs: rows, artists: [...profiles.values()] };
}

export async function loadArtistAssociationPlan(deps: Parameters<typeof loadArtistHealthSnapshot>[0]) {
  const snapshot = await loadArtistHealthSnapshot(deps);
  return buildArtistAssociationPlan(snapshot.artists, snapshot.songs);
}

export async function applyArtistAssociationRepair(deps: {
  authorize: () => Promise<{userId: string}>;
  listArtists: (limit: number) => Promise<AuditArtist[]>;
  listSongs: (limit: number) => Promise<AuditSong[]>;
  commit: (batch: ArtistAssociationBatch, actor: string) => Promise<void>;
}, input: {selected: unknown[]; confirmed: boolean}) {
  const actor = await deps.authorize();
  if (!input.confirmed || !input.selected.length || input.selected.length > ARTIST_ASSOCIATION_BATCH_LIMIT ||
    !input.selected.every((key): key is string => typeof key === "string" && /^[a-f0-9]{64}$/.test(key)) ||
    new Set(input.selected).size !== input.selected.length) {
    return { repaired: 0, message: `Confirm and select 1–${ARTIST_ASSOCIATION_BATCH_LIMIT} distinct songs.` };
  }
  const plan = await loadArtistAssociationPlan({...deps, authorize: async () => actor});
  const map = new Map(plan.candidates.map(row => [row.key, row]));
  const rows = input.selected.map(key => map.get(key));
  if (rows.some(row => !row)) return { repaired: 0, message: "Preview changed. Refresh before applying the entire batch; no changes were made." };
  const batch = buildAssociationBatch(rows as ArtistAssociationCandidate[]);
  await deps.commit(batch, actor.userId);
  return { repaired: batch.songs.length, message: `Repaired ${batch.songs.length} songs and verified their artist profiles.` };
}
