export const adminNavigation = [
  { href: "/admin", label: "Overview", description: "Your content workspace." },
  { href: "/admin/songs", label: "Songs", description: "Manage the song catalogue." },
  { href: "/admin/artists", label: "Artists", description: "Manage artist profiles." },
  { href: "/admin/playlists", label: "Playlists", description: "Curate genre playlists." },
  { href: "/admin/requests", label: "Requests", description: "Review incoming song requests." },
  { href: "/admin/cover-submissions", label: "Cover Submissions", description: "Review YouTube interpretations." },
  { href: "/admin/lyrics-health", label: "Lyrics Health", description: "Monitor canonical lyric quality." },
  { href: "/admin/seo", label: "SEO Insights", description: "Monitor search traffic and content opportunities." },
] as const;

export function isAdminRouteActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === href || pathname === "/admin/";
  return pathname === href || pathname.startsWith(href + "/");
}
