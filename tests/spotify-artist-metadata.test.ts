import test from "node:test";
import assert from "node:assert/strict";
import { parseSpotifyArtistId, fetchSpotifyArtistMetadata, fetchSpotifyTrackArtistCandidates } from "@/integrations/spotify/spotify-artist-metadata";

const artistId = "A".repeat(22), track1 = "B".repeat(22), track2 = "C".repeat(22);
const credentials = { clientId: "id", clientSecret: "secret" };

test("Spotify artist-ID parser rejects arbitrary requests, track URLs and credentials in the URL", () => {
  for (const value of [artistId, "spotify:artist:" + artistId, "https://open.spotify.com/intl-en/artist/" + artistId + "?si=foo"])
    assert.equal(parseSpotifyArtistId(value), artistId);
  for (const value of ["https://example.com/artist/" + artistId, "https://open.spotify.com/track/" + artistId,
    "http://open.spotify.com/artist/" + artistId, "https://x:pass@open.spotify.com/artist/" + artistId])
    assert.equal(parseSpotifyArtistId(value), null);
});

test("artist metadata lookup uses fixed endpoints, validates returned identity and tolerates missing genres", async () => {
  const calls: string[] = [];
  const fetcher = (async (url: string, options: RequestInit) => {
    calls.push(url); assert.equal(options.cache, "no-store"); assert.ok(options.signal);
    if (calls.length === 1) return Response.json({ access_token: "token" });
    assert.equal((options.headers as Record<string,string>).Authorization, "Bearer token");
    return Response.json({ id: artistId, name: " Artist ", images: [{ url: "http://unsafe.example" }, { url: "https://example.com/safe" }] });
  }) as typeof fetch;
  const result = await fetchSpotifyArtistMetadata(artistId, credentials, fetcher);
  assert.deepEqual(calls, ["https://accounts.spotify.com/api/token", "https://api.spotify.com/v1/artists/" + artistId]);
  assert.deepEqual(result, { artistId, name: "Artist", url: "https://open.spotify.com/artist/" + artistId, genres: [], imageUrl: "https://example.com/safe" });
  await assert.rejects(() => fetchSpotifyArtistMetadata("https://example.com", credentials, fetcher), /valid Spotify/);
  assert.equal(calls.length, 2);
});

test("track-based identity discovery uses one token, bounded track lookups and reports partial failures", async () => {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    if (url.includes("accounts.spotify.com")) return Response.json({ access_token: "token" });
    if (url.endsWith(track1)) return Response.json({ id: track1, artists: [{ id: artistId, name: "Artist" }, { id: "invalid", name: "Other" }] });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const result = await fetchSpotifyTrackArtistCandidates([track1, track2, track1], credentials, fetcher);
  assert.equal(calls.length, 3);
  assert.equal(result.failedTracks, 1);
  assert.deepEqual(result.candidates, [{ artistId, name: "Artist", url: "https://open.spotify.com/artist/" + artistId, trackId: track1 }]);
  await assert.rejects(() => fetchSpotifyTrackArtistCandidates(["bad"], credentials, fetcher), /valid track/);
  assert.equal(calls.length, 3);
});
