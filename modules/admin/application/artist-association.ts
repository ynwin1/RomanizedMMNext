import { createHash } from "node:crypto";
import { artistIdentityNames, normalizeArtistName } from "../../artists/domain/artist-name";
import type { SongArtist } from "../../songs/domain/song.types";
import { songArtistFingerprint } from "../../songs/domain/song-artist-evidence";
import { loadArtistHealthSnapshot, type AuditArtist, type AuditSong } from "./artist-health";
import { ARTIST_ASSOCIATION_BATCH_LIMIT } from "./artist-association.constants";

const idPattern = /^[a-f0-9]{24}$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validInt = (value: unknown, min = 0): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min;

type ProfileTarget = { id: string; slug: string; name: string; revision: number };
type RepairArtist = ProfileTarget & { index: number; missingReverse: boolean; needsLink: boolean; match: "existing" | "suggested" };
export type ArtistAssociationCandidate = {
  key: string;
  mmid: number;
  title: string;
  revision: number;
  creditFingerprint: string;
  artists: RepairArtist[];
};
export type ArtistAssociationBatch = { songs: ArtistAssociationCandidate[]; artists: Array<ProfileTarget & { mmids: number[] }> };

function readCredit(value: unknown, strict: boolean): SongArtist | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if ((strict && Object.keys(row).some(key => !["name", "slug", "artistId"].includes(key))) || typeof row.name !== "string" || !row.name.trim()) return null;
  if (row.slug != null && typeof row.slug !== "string") return null;
  if (row.artistId != null && typeof row.artistId !== "string") return null;
  return { name: row.name, ...(row.slug ? {slug: row.slug as string} : {}), ...(row.artistId ? {artistId: row.artistId as string} : {}) };
}

// Full-array migrations still require a strict shape; field-only repairs preserve extra legacy fields.
export function parsedCredit(value: unknown) { return readCredit(value, true); }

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

/** Repair independently verified credits, preserving all other credits and legacy fields. */
export function buildArtistAssociationPlan(artists: readonly AuditArtist[], songs: readonly AuditSong[]) {
  const bySlug = new Map<string, AuditArtist[]>();
  const byName = new Map<string, AuditArtist[]>();
  const ids = new Map<unknown, number>();
  for (const song of songs) ids.set(song.mmid, (ids.get(song.mmid) ?? 0) + 1);
  for (const artist of artists) {
    if (typeof artist.slug === "string") append(bySlug, artist.slug, artist);
    for (const name of artistIdentityNames(artist)) append(byName, name, artist);
  }
  const candidates: ArtistAssociationCandidate[] = [];
  const manual: Array<{mmid: number | null; title: string; issues: string[]}> = [];
  let cleanSongs = 0;
  for (const song of songs) {
    const mmid = validInt(song.mmid, 1) ? song.mmid : null;
    const title = typeof song.songName === "string" ? song.songName : "(Missing song title)";
    const revision = song.revision ?? 0;
    if (mmid === null || ids.get(mmid) !== 1 || !validInt(revision) || !Array.isArray(song.artistName) || !song.artistName.length) {
      manual.push({mmid: mmid !== null && ids.get(mmid) === 1 ? mmid : null, title, issues: [mmid === null || ids.get(mmid) !== 1 ? "Song ID needs review." : !validInt(revision) ? "Song record needs review." : "No artist credited."]});
      continue;
    }
    const raw = song.artistName;
    const repairs: RepairArtist[] = [];
    const issues: string[] = [];
    for (const [index, value] of raw.entries()) {
      const credit = readCredit(value, false);
      if (!credit) { issues.push("An artist credit is incomplete or invalid."); continue; }
      const issue = (reason: string) => issues.push(`${credit.name}: ${reason}`);
      const matches = credit.slug ? bySlug.get(credit.slug) ?? [] : byName.get(normalizeArtistName(credit.name)) ?? [];
      if (!matches.length) { issue(credit.slug ? "The linked artist profile was not found." : "No matching artist profile."); continue; }
      if (matches.length !== 1) { issue("More than one artist profile matches."); continue; }
      const artist = matches[0];
      const target = targetFor(artist);
      if (!target) { issue("Artist profile needs review."); continue; }
      const names = artistIdentityNames(artist);
      if (!names.includes(normalizeArtistName(credit.name))) { issue("Credited name differs from the linked artist."); continue; }
      if (credit.artistId && credit.artistId !== target.id) { issue("Conflicting artist link."); continue; }
      // Even an otherwise invalid sibling may refer to the same artist; do not introduce a duplicate link.
      const repeated = raw.some((other, otherIndex) => {
        if (index === otherIndex || !other || typeof other !== "object" || Array.isArray(other)) return false;
        const row = other as Record<string, unknown>;
        return row.slug === target.slug || row.artistId === target.id ||
          (typeof row.slug !== "string" || !row.slug) && names.includes(normalizeArtistName(row.name));
      });
      if (repeated) { issue("This artist is credited more than once."); continue; }
      if (artist.songs !== undefined && !Array.isArray(artist.songs) ||
          Array.isArray(artist.songs) && artist.songs.length >= 5000 && !artist.songs.includes(mmid)) {
        issue("Artist song list needs review."); continue;
      }
      const missingReverse = !Array.isArray(artist.songs) || !artist.songs.includes(mmid);
      const needsLink = credit.slug !== target.slug || credit.artistId !== target.id;
      if (needsLink || missingReverse) repairs.push({...target, index, missingReverse, needsLink, match: credit.slug || credit.artistId ? "existing" : "suggested"});
    }
    if (issues.length) manual.push({mmid, title, issues: [...new Set(issues)]});
    if (!repairs.length) { if (!issues.length) cleanSongs++; continue; }
    const creditFingerprint = songArtistFingerprint(raw);
    const key = createHash("sha256").update(JSON.stringify([mmid, revision, creditFingerprint, repairs])).digest("hex");
    candidates.push({key, mmid, title, revision, creditFingerprint, artists: repairs});
  }
  return {candidates, manual, manualSongs: manual.length, cleanSongs, totalSongs: songs.length};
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
}, input: {selected: unknown[]; confirmed: boolean; scope?: unknown; artistId?: unknown}) {
  const actor = await deps.authorize();
  if ((input.scope !== undefined && input.scope !== "existing" && input.scope !== "suggested") ||
      (input.artistId !== undefined && (typeof input.artistId !== "string" || !idPattern.test(input.artistId))) ||
      !input.confirmed || !input.selected.length || input.selected.length > ARTIST_ASSOCIATION_BATCH_LIMIT ||
    !input.selected.every((key): key is string => typeof key === "string" && /^[a-f0-9]{64}$/.test(key)) ||
    new Set(input.selected).size !== input.selected.length) {
    return { repaired: 0, message: `Select up to ${ARTIST_ASSOCIATION_BATCH_LIMIT} songs to fix.` };
  }
  const plan = await loadArtistAssociationPlan({...deps, authorize: async () => actor});
  const map = new Map(plan.candidates.map(row => [row.key, row]));
  const rows = input.selected.map(key => {
    const row = map.get(key);
    if (!row) return undefined;
    const artists = row.artists.filter(artist => (!input.scope || artist.match === input.scope) && (!input.artistId || artist.id === input.artistId));
    return artists.length ? {...row, artists} : undefined;
  });
  if (rows.some(row => !row)) return { repaired: 0, message: "The song links changed. Reload and try again. No changes were made." };
  const batch = buildAssociationBatch(rows as ArtistAssociationCandidate[]);
  await deps.commit(batch, actor.userId);
  return { repaired: batch.songs.length, message: `Fixed artist links on ${batch.songs.length} songs.` };
}
