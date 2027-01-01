/** Conservative comparison for suggestions; a name is not a unique artist identity. */
export function normalizeArtistName(value: unknown): string {
  return typeof value === "string"
    ? value.trim().normalize("NFC").replace(/\s+/gu, " ").toLowerCase()
    : "";
}

export function artistIdentityNames(artist: { name?: unknown; nameMy?: unknown; aliases?: unknown }): string[] {
  return [...new Set([artist.name, artist.nameMy, ...(Array.isArray(artist.aliases) ? artist.aliases : [])]
    .map(normalizeArtistName).filter(Boolean))];
}
