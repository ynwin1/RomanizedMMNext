/** Public, localized pages must not invoke Clerk's browser handshake.
 * Keep this an explicit allowlist: admin, API and unknown routes must continue
 * through authenticated middleware, even when prefixed with a locale.
 */
const PUBLIC_PAGE_PATHS = new Set([
  "",
  "/about",
  "/song-catalogue",
  "/artist-catalogue",
  "/song-request",
  "/playlists",
  "/moods",
  "/game-modes",
  "/game-modes/guess-the-lyrics",
  "/game-modes/guess-the-song",
]);

export function isAnonymousSeoRoute(pathname: string): boolean {
  // Let next-intl negotiate the locale for the public root URL.
  if (pathname === "/") return true;

  const match = /^\/(en|my)(?=\/|$)(.*)$/.exec(pathname);
  if (!match) return false;

  const path = match[2].replace(/\/$/, "");
  return PUBLIC_PAGE_PATHS.has(path) ||
    /^\/song\/[^/]+\/[^/]+$/.test(path) ||
    /^\/artist\/[^/]+$/.test(path) ||
    /^\/artist\/[a-z0-9]+(?:-[a-z0-9]+)*\/suggest$/.test(path);
}

/** These machine-readable resources have no locale and never require Clerk. */
export function isPublicSeoAssetRoute(pathname: string): boolean {
  return pathname === "/sitemap.xml" || pathname === "/robots.txt";
}
