export interface SearchRange { startDate: string; endDate: string }
export interface SearchMetrics { clicks: number; impressions: number; ctr: number; position: number }
export interface SearchPage extends SearchMetrics { url: string }
export interface SearchPeriod {
  range: SearchRange;
  totals: SearchMetrics | null;
  pages: SearchPage[];
  rowLimitReached: boolean;
}
export type SearchConsoleReport =
  | { status: "ready"; current: SearchPeriod; previous: SearchPeriod }
  | { status: "not_configured" | "invalid_configuration" | "permission_denied" | "unavailable" };

/** Search Console dates use Pacific Time; use a three-day reporting lag to allow data to settle. */
export function searchConsoleRanges(now: Date = new Date()): { current: SearchRange; previous: SearchRange } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
  const today = Date.UTC(part("year"), part("month") - 1, part("day"));
  const date = (offset: number) => new Date(today + offset * 86400000).toISOString().slice(0, 10);
  return {
    current: { startDate: date(-30), endDate: date(-3) },
    previous: { startDate: date(-58), endDate: date(-31) },
  };
}

export interface SongVisibilityCandidate {
  mmid: number;
  songName: string;
  createdAt?: Date;
}

export interface OpportunityPage extends SearchPage {
  kind: "song" | "artist";
  label: string;
  editHref: string;
  mmid?: number;
}

function identifyPage(row: SearchPage): OpportunityPage | null {
  try {
    const url = new URL(row.url);
    if (url.origin !== "https://www.romanizedmm.com" || url.search || url.hash) return null;
    const song = /^\/(en|my)\/song\/([^/]+)\/(\d+)$/.exec(url.pathname);
    if (song) {
      const mmid = Number(song[3]);
      if (!Number.isSafeInteger(mmid) || mmid <= 0) return null;
      return { ...row, kind:"song", mmid, label: decodeURIComponent(song[2]), editHref: `/admin/songs/${mmid}/edit` };
    }
    const artist = /^\/(en|my)\/artist\/([^/]+)$/.exec(url.pathname);
    if (artist) {
      const slug = decodeURIComponent(artist[2]);
      if (!slug || slug === "." || slug === ".." || slug.includes("/") || slug.includes("\\")) return null;
      return { ...row, kind:"artist", label:slug, editHref:`/admin/artists/${encodeURIComponent(slug)}/edit` };
    }
  } catch { /* Ignore malformed or unrelated URLs. */ }
  return null;
}

/** Heuristics are review candidates, never automatic edits or claims of indexation. */
export function searchOpportunities(current: SearchPeriod, previous: SearchPeriod, recentSongs: readonly SongVisibilityCandidate[]) {
  const pages = current.pages.flatMap(row => {
    const page = identifyPage(row);
    return page ? [page] : [];
  });
  const prior = new Map(previous.pages.map(row => [row.url, row]));
  const lowCtr = pages.filter(p => p.kind === "song" && p.impressions >= 100 && p.position >= 1 && p.position <= 20 && p.ctr < 0.03)
    .sort((a,b) => b.impressions - a.impressions);
  const nearTop = pages.filter(p => p.kind === "song" && p.impressions >= 100 && p.position > 3 && p.position <= 10)
    .sort((a,b) => b.impressions - a.impressions);
  const declines = pages.flatMap(p => {
    const old = prior.get(p.url);
    if (!old || old.clicks < 20 || old.clicks - p.clicks < 10 || p.clicks > old.clicks * 0.7) return [];
    return [{ ...p, previousClicks: old.clicks, lostClicks: old.clicks - p.clicks }];
  }).sort((a,b) => b.lostClicks - a.lostClicks);
  const artists = pages.filter(p => p.kind === "artist" && p.impressions >= 100 && p.position >= 1 && p.position <= 20 && p.ctr < 0.03)
    .sort((a,b) => b.impressions - a.impressions);
  const observed = new Set(pages.filter(p => p.kind === "song" && p.impressions > 0).map(p => p.mmid));
  const oldest = Date.parse(current.range.startDate+"T00:00:00Z");
  const mature = Date.parse(current.range.endDate+"T00:00:00Z") - 7*86400000;
  // Only report missing rows as "no visibility returned", and suppress if the page report hit its cap.
  const newWithoutVisibility = current.rowLimitReached || !current.totals ? [] : recentSongs.filter(song => {
    const added = song.createdAt?.getTime();
    return added !== undefined && added >= oldest && added <= mature && !observed.has(song.mmid);
  });
  return { lowCtr, nearTop, declines, artists, newWithoutVisibility };
}
