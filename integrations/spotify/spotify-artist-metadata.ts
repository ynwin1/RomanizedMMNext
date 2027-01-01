export type SpotifyArtistMetadata = {
  artistId: string; name: string; url: string; genres: string[]; imageUrl?: string;
};

export function parseSpotifyArtistId(input: string): string | null {
  const value = input.trim();
  if (/^[A-Za-z0-9]{22}$/.test(value)) return value;
  const uri = /^spotify:artist:([A-Za-z0-9]{22})$/.exec(value);
  if (uri) return uri[1];
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "open.spotify.com" || url.username || url.password || url.port) return null;
    return /^\/(?:intl-[a-z]{2}\/)?artist\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch { return null; }
}

async function fetchArtistToken(credentials: { clientId: string; clientSecret: string }, fetcher: typeof fetch) {
  if (!credentials.clientId || !credentials.clientSecret) throw new Error("Configure Spotify credentials first.");
  const tokenResponse = await fetcher("https://accounts.spotify.com/api/token", {
    method: "POST", headers: { Authorization: `Basic ${Buffer.from(credentials.clientId + ":" + credentials.clientSecret).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!tokenResponse.ok) throw new Error("Spotify authentication failed.");
  const token = await tokenResponse.json() as { access_token?: unknown };
  if (typeof token.access_token !== "string" || !token.access_token) throw new Error("Spotify did not return an access token.");
  return token.access_token;
}

export async function fetchSpotifyArtistMetadata(input: string, credentials: { clientId: string; clientSecret: string },
  fetcher: typeof fetch = fetch): Promise<SpotifyArtistMetadata> {
  const artistId = parseSpotifyArtistId(input);
  if (!artistId) throw new Error("Enter a valid Spotify artist profile URL or ID.");
  const accessToken = await fetchArtistToken(credentials, fetcher);
  const response = await fetcher(`https://api.spotify.com/v1/artists/${artistId}`, {
    headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(response.status === 404 ? "Spotify artist not found." : "Spotify artist lookup failed.");
  const artist = await response.json() as { id?: unknown; name?: unknown; genres?: unknown; images?: unknown };
  if (artist.id !== artistId || typeof artist.name !== "string" || !artist.name.trim() || artist.name.length > 500)
    throw new Error("Spotify returned incomplete artist identity metadata.");
  const genres = Array.isArray(artist.genres) ? [...new Set(artist.genres.filter((genre): genre is string =>
    typeof genre === "string" && !!genre.trim() && genre.length <= 500).map(genre => genre.trim()))].slice(0, 20) : [];
  const imageUrl = Array.isArray(artist.images) ? artist.images.flatMap((image: any) => {
    try { return typeof image?.url === "string" && image.url.length <= 2048 && new URL(image.url).protocol === "https:" ? [image.url] : []; }
    catch { return []; }
  })[0] : undefined;
  return { artistId, name: artist.name.trim(), url: `https://open.spotify.com/artist/${artistId}`, genres, imageUrl };
}


/** Up to three user-catalogued tracks, one token, and no automatic identity selection. */
export async function fetchSpotifyTrackArtistCandidates(trackIds: readonly string[], credentials: { clientId: string; clientSecret: string },
  fetcher: typeof fetch = fetch) {
  const ids = [...new Set(trackIds)];
  if (!ids.length || ids.length > 3 || !ids.every(id => /^[A-Za-z0-9]{22}$/.test(id))) throw new Error("Provide one to three valid track IDs.");
  const accessToken = await fetchArtistToken(credentials, fetcher);
  const results = await Promise.all(ids.map(async trackId => {
    try {
      const response = await fetcher(`https://api.spotify.com/v1/tracks/${trackId}`, {
        headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return null;
      const track = await response.json() as { id?: unknown; artists?: unknown };
      if (track.id !== trackId || !Array.isArray(track.artists)) return null;
      return track.artists.flatMap(artist => {
        if (!artist || typeof artist.id !== "string" || !/^[A-Za-z0-9]{22}$/.test(artist.id) ||
            typeof artist.name !== "string" || !artist.name.trim() || artist.name.length > 500) return [];
        return [{ artistId: artist.id, name: artist.name.trim(), url: `https://open.spotify.com/artist/${artist.id}`, trackId }];
      }).slice(0, 30);
    } catch { return null; }
  }));
  return { candidates: results.flatMap(result => result ?? []), failedTracks: results.filter(result => result === null).length };
}
