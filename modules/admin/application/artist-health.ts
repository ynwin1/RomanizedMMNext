import { artistIdentityNames, normalizeArtistName } from "../../artists/domain/artist-name";

/** Read model for legacy catalogue integrity. No writes or automatic identity resolution. */
export interface AuditArtist {
  id: string;
  revision?: number;
  name?: unknown;
  nameMy?: unknown;
  aliases?: unknown;
  slug?: unknown;
  imageLink?: unknown;
  biography?: unknown;
  biographyMy?: unknown;
  type?: unknown;
  musicGenre?: unknown;
  socials?: unknown;
  songs?: unknown;
}

export interface AuditSong {
  revision?: number;
  mmid?: unknown;
  songName?: unknown;
  artistName?: unknown;
}

export const ARTIST_HEALTH_RECORD_LIMIT = 10_000;

type SongRef = { mmid: number | null; title: string };
type CreditIssueKind = "missing-profile-candidate" | "name-only-match" | "ambiguous-name" | "broken-slug" | "ambiguous-slug" | "name-mismatch" | "invalid-credit" | "duplicate-credit" | "identity-mismatch" | "missing-artist-id";
type ReferenceIssueKind = "missing-reverse" | "stale-reverse" | "reverse-without-link" | "duplicate-reverse" | "invalid-reverse";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const slugOf = (value: unknown) => typeof value === "string" ? value : "";
const idOf = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const nonemptyArray = (value: unknown) => Array.isArray(value) && value.some(item => !!text(item));
const isWebUrl = (value: unknown) => {
  try { return ["https:", "http:"].includes(new URL(text(value)).protocol); }
  catch { return false; }
};

/** Conservative comparison; preserve punctuation and Burmese spelling. Name equality is not identity. */
export const normalizeAuditName = normalizeArtistName;

function append<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}

export function buildArtistHealth(artists: readonly AuditArtist[], songs: readonly AuditSong[]) {
  const bySlug = new Map<string, AuditArtist[]>();
  const byId = new Map<string, AuditArtist>();
  const byName = new Map<string, AuditArtist[]>();
  for (const artist of artists) {
    const slug = slugOf(artist.slug);
    byId.set(artist.id, artist);
    if (slug) append(bySlug, slug, artist);
    for (const name of artistIdentityNames(artist)) append(byName, name, artist);
  }

  const creditIssues: Array<{ kind: CreditIssueKind; name: string; slug: string; song: SongRef; candidates: string[] }> = [];
  const referenceIssues: Array<{ kind: ReferenceIssueKind; artistId: string; artistName: string; slug: string; mmid: number | null }> = [];
  const profileName = (artist: AuditArtist) => text(artist.name) || "(Missing name)";
  const artistLabel = (artist: AuditArtist) => `${profileName(artist)} (${slugOf(artist.slug) || "no slug"})`;
  const forward = new Map<string, Set<number>>();
  const songIds = new Set<number>();
  const creditedNames = new Set<string>();
  const confirmedArtists = new Set<string>();
  let totalCredits = 0, linkedCredits = 0, songsNeedingReview = 0, songsWithoutCredits = 0, invalidSongIds = 0;

  for (const song of songs) {
    const mmid = idOf(song.mmid);
    if (mmid !== null) songIds.add(mmid);
    else invalidSongIds++;
    const ref: SongRef = { mmid, title: text(song.songName) || "(Missing song title)" };
    const credits = Array.isArray(song.artistName) ? song.artistName : [];
    const issueStart = creditIssues.length;
    const issue = (kind: CreditIssueKind, name = "", slug = "", matches: AuditArtist[] = []) =>
      creditIssues.push({ kind, name, slug, song: ref, candidates: matches.map(artistLabel) });

    if (!credits.length) {
      songsWithoutCredits++;
      issue("invalid-credit");
    }
    const seenProfiles = new Set<string>();
    const seenUnresolved = new Set<string>();
    for (const credit of credits) {
      totalCredits++;
      if (!isRecord(credit)) { issue("invalid-credit"); continue; }
      const name = text(credit.name);
      const normalized = normalizeAuditName(name);
      const slug = slugOf(credit.slug);
      if (normalized) creditedNames.add(normalized);
      if (!normalized) issue("invalid-credit", name, slug);
      const matches = normalized ? byName.get(normalized) ?? [] : [];
      const slugMatches = slug ? bySlug.get(slug) ?? [] : [];
      if (slugMatches.length === 1) {
        const artist = slugMatches[0];
        if (credit.artistId != null && credit.artistId !== "" && credit.artistId !== artist.id) {
          issue("identity-mismatch", name, slug, [artist]);
          continue;
        }
        linkedCredits++;
        confirmedArtists.add(artist.id);
        if (!credit.artistId && /^[a-f0-9]{24}$/i.test(artist.id)) issue("missing-artist-id", name, slug, [artist]);
        if (!artistIdentityNames(artist).includes(normalized)) issue("name-mismatch", name, slug, [artist]);
        if (seenProfiles.has(artist.id)) issue("duplicate-credit", name, slug, [artist]);
        seenProfiles.add(artist.id);
        if (mmid !== null) {
          const ids = forward.get(artist.id) ?? new Set<number>();
          ids.add(mmid);
          forward.set(artist.id, ids);
        }
        continue;
      }
      if (!slug && credit.artistId != null && credit.artistId !== "") {
        const idMatch = typeof credit.artistId === "string" ? byId.get(credit.artistId) : undefined;
        issue("identity-mismatch", name, slug, idMatch ? [idMatch] : []);
      } else if (slug) issue(slugMatches.length > 1 ? "ambiguous-slug" : "broken-slug", name, slug, slugMatches.length ? slugMatches : matches);
      else if (normalized) issue(matches.length > 1 ? "ambiguous-name" : matches.length === 1 ? "name-only-match" : "missing-profile-candidate", name, "", matches);
      if (normalized) {
        const key = JSON.stringify([slug, normalized]);
        if (seenUnresolved.has(key)) issue("duplicate-credit", name, slug, matches);
        seenUnresolved.add(key);
      }
    }
    if (creditIssues.length !== issueStart || mmid === null) songsNeedingReview++;
  }

  const profileRows = artists.map(artist => {
    const name = profileName(artist);
    const slug = slugOf(artist.slug);
    const incoming = forward.get(artist.id) ?? new Set<number>();
    const stored = new Set<number>();
    const issue = (kind: ReferenceIssueKind, mmid: number | null) =>
      referenceIssues.push({ kind, artistId: artist.id, artistName: name, slug, mmid });
    if (artist.songs != null && !Array.isArray(artist.songs)) issue("invalid-reverse", null);
    for (const value of Array.isArray(artist.songs) ? artist.songs : []) {
      const mmid = idOf(value);
      if (mmid === null) { issue("invalid-reverse", null); continue; }
      if (stored.has(mmid)) { issue("duplicate-reverse", mmid); continue; }
      stored.add(mmid);
      if (!songIds.has(mmid)) issue("stale-reverse", mmid);
      else if (!incoming.has(mmid)) issue("reverse-without-link", mmid);
    }
    for (const mmid of incoming) if (!stored.has(mmid)) issue("missing-reverse", mmid);
    const missing = [
      ...(!text(artist.name) ? ["Name"] : []),
      ...(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? ["Valid slug"] : []),
      ...(!isWebUrl(artist.imageLink) ? ["Photo URL"] : []),
      ...(!text(artist.biography) ? ["English biography"] : []),
      ...(!text(artist.biographyMy) ? ["Burmese biography"] : []),
      ...(!text(artist.type) ? ["Type"] : []),
      ...(!nonemptyArray(artist.musicGenre) ? ["Genre"] : []),
      ...(!(isRecord(artist.socials) && Object.values(artist.socials).some(isWebUrl)) ? ["Social links"] : []),
    ];
    return { id: artist.id, name, slug, linkedSongs: incoming.size, storedSongs: stored.size, missing };
  });

  const duplicates = [
    ...[...byName].filter(([, group]) => group.length > 1).map(([key, group]) => ({ kind: "name" as const, key, profiles: group.map(artistLabel) })),
    ...[...bySlug].filter(([, group]) => group.length > 1).map(([key, group]) => ({ kind: "slug" as const, key, profiles: group.map(artistLabel) })),
  ];
  // Group unresolved credits by observed name and failure reason, not by assumed artist identity.
  const creditGroups = new Map<string, { kind: CreditIssueKind; name: string; slug: string; candidates: string[]; count: number; songs: SongRef[]; songKeys: Set<string> }>();
  for (const { kind, name, slug, song, candidates } of creditIssues) {
    const key = JSON.stringify([kind, normalizeAuditName(name), slug]);
    const group = creditGroups.get(key);
    const songKey = JSON.stringify([song.mmid, song.title]);
    if (group) { group.count++; if (!group.songKeys.has(songKey)) { group.songKeys.add(songKey); group.songs.push(song); } }
    else creditGroups.set(key, { kind, name, slug, candidates, count: 1, songs: [song], songKeys: new Set([songKey]) });
  }
  return {
    counts: {
      artists: artists.length, songs: songs.length, creditNames: creditedNames.size, totalCredits, linkedCredits,
      confirmedArtists: confirmedArtists.size, songsNeedingReview, songsWithoutCredits, invalidSongIds,
      artistsWithoutLinkedSongs: artists.length - confirmedArtists.size,
      missingProfileNames: new Set(creditIssues.filter(issue => issue.kind === "missing-profile-candidate").map(issue => normalizeAuditName(issue.name))).size,
      duplicateGroups: duplicates.length, referenceIssues: referenceIssues.length,
      missingPhoto: profileRows.filter(row => row.missing.includes("Photo URL")).length,
      missingBiography: profileRows.filter(row => row.missing.includes("English biography") && row.missing.includes("Burmese biography")).length,
      missingSocials: profileRows.filter(row => row.missing.includes("Social links")).length,
    },
    creditGroups: [...creditGroups.values()].map(({ songKeys: _songKeys, ...group }) => group)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    referenceIssues,
    duplicates,
    profiles: profileRows,
  };
}

export class ArtistHealthLimitError extends Error {
  constructor() {
    super("Artist health scan exceeded the supported record limit. No partial report was produced.");
    this.name = "ArtistHealthLimitError";
  }
}

/** Authorization must succeed before either catalogue read runs. */
export async function loadArtistHealthSnapshot(dependencies: {
  authorize: () => Promise<unknown>;
  listArtists: (limit: number) => Promise<AuditArtist[]>;
  listSongs: (limit: number) => Promise<AuditSong[]>;
}) {
  await dependencies.authorize();
  const limit = ARTIST_HEALTH_RECORD_LIMIT;
  const [artists, songs] = await Promise.all([dependencies.listArtists(limit + 1), dependencies.listSongs(limit + 1)]);
  if (artists.length > limit || songs.length > limit) throw new ArtistHealthLimitError();
  return { artists, songs };
}

export async function loadArtistHealth(dependencies: Parameters<typeof loadArtistHealthSnapshot>[0]) {
  const { artists, songs } = await loadArtistHealthSnapshot(dependencies);
  return buildArtistHealth(artists, songs);
}
