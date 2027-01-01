import test from "node:test";
import assert from "node:assert/strict";
import { ArtistResearchInputSchema, flattenArtistResearchValues, validateArtistResearchValue } from "@/modules/artists/application/artist-research.validation";
import { ArtistResearchService, researchFingerprint, type ArtistResearchRecord, type ResearchCandidate } from "@/modules/artists/application/artist-research.service";
import { buildSpotifyArtistResearch } from "@/modules/artists/application/spotify-artist-research";
import { stageArtistResearchCandidate } from "@/modules/artists/infrastructure/artist-research.repository";
import ArtistResearchModel from "@/modules/artists/infrastructure/artist-research.model";
import { researchFormValues, researchSourceFromForm } from "@/app/admin/artists/[slug]/research/research-form.data";

const artist = { id: "507f191e810c19729de860ec", slug: "artist", name: "Artist", aliases: ["Known Alias"], revision: 3, likes: 0, songs: [], musicGenre: [] };
const source = { kind: "artist-response" as const, notes: "Response provided directly to the site." };
const input = { values: { nameMy: "မြန်မာ", musicGenre: ["Rock"], socials: { facebook: "https://example.com/artist" } }, source };

test("research is field-level, source-backed and rejects identity, reverse list or arbitrary field mutation", () => {
  const parsed = ArtistResearchInputSchema.parse(input);
  assert.deepEqual(flattenArtistResearchValues(parsed.values), [
    { field: "nameMy", value: "မြန်မာ" }, { field: "musicGenre", value: ["Rock"] },
    { field: "socials.facebook", value: "https://example.com/artist" },
  ]);
  for (const values of [{ slug: "new" }, { name: "Injected" }, { songs: [17] }, { likes: 10 }, { "socials.$set": "injected" }])
    assert.equal(ArtistResearchInputSchema.safeParse({ values, source }).success, false);
  assert.equal(ArtistResearchInputSchema.safeParse({ values: input.values, source: { kind: "official", notes: "No link" } }).success, false);
  assert.equal(ArtistResearchInputSchema.safeParse({ values: input.values, source: { kind: "community" } }).success, false);
  assert.throws(() => validateArtistResearchValue("socials.youtube", "javascript:alert(1)"));
  assert.throws(() => validateArtistResearchValue("musicGenre", []));
  assert.throws(() => validateArtistResearchValue("$set" as any, "bad"));
});

test("research capture stages private pending candidates idempotently without an artist write", async () => {
  const store = new Map<string, ArtistResearchRecord>();
  let reads = 0;
  const service = new ArtistResearchService({
    getArtist: async () => { reads++; return artist; },
    async stageCandidate(candidate) {
      const existing = store.get(candidate.fingerprint);
      if (existing) return existing;
      const record = { ...candidate, id: "candidate-" + store.size, status: "pending" as const, createdAt: new Date() };
      store.set(candidate.fingerprint, record); return record;
    },
    async listForArtist(id) { assert.equal(id, artist.id); return [...store.values()]; },
  });
  await assert.rejects(() => service.stage("artist", { values: {}, source }, "admin"), /at least one/);
  assert.equal(reads, 0);
  const staged = await service.stage("artist", input, "admin");
  assert.equal(staged.length, 3);
  assert.ok(staged.every(item => item.status === "pending" && item.baseRevision === 3 && item.artistId === artist.id && item.createdBy === "admin"));
  await service.stage("artist", input, "admin");
  assert.equal(store.size, 3);
  assert.equal((await service.listForArtist("artist")).length, 3);
  assert.notEqual(researchFingerprint(artist.id, "nameMy", "မြန်မာ", source), researchFingerprint(artist.id, "nameMy", "မြန်မာ", { ...source, notes: "Other evidence" }));
  const archived = new ArtistResearchService({
    getArtist: async () => ({ ...artist, mergedInto: { artistId: "target", slug: "target", mergedAt: new Date() } }),
    stageCandidate: async () => { throw new Error("unexpected write"); },
    listForArtist: async () => [],
  });
  await assert.rejects(() => archived.stage("artist", input, "admin"), /active artist/);
});

test("Mongo candidate insert uses setOnInsert only so recapture never changes a review", async t => {
  const database = require("@/infrastructure/database/mongodb");
  t.mock.method(database, "default", async () => {});
  const candidate: ResearchCandidate = { artistId: artist.id, artistSlug: artist.slug, artistName: artist.name, baseRevision: 3,
    field: "nameMy", value: "မြန်မာ", source, createdBy: "admin", fingerprint: "hash" };
  t.mock.method(ArtistResearchModel as any, "findOneAndUpdate", (filter: any, update: any, options: any) => {
    assert.deepEqual(filter, { fingerprint: "hash" });
    assert.deepEqual(Object.keys(update), ["$setOnInsert"]);
    assert.equal(update.$setOnInsert.status, "pending");
    assert.equal(options.timestamps, false);
    return { lean: async () => ({ _id: "prior", ...candidate, createdAt: new Date(), status: "accepted", reviewedBy: "reviewer" }) };
  });
  const prior = await stageArtistResearchCandidate(candidate);
  assert.equal(prior.status, "accepted");
  assert.equal(prior.reviewedBy, "reviewer");
});

test("Spotify generates only supported missing fields after exact identity match, never artwork, facts or popularity", () => {
  const metadata = { name: "Known Alias", url: "https://open.spotify.com/artist/example", genres: ["rock"],
    imageUrl: "https://example.com/photo.jpg", followers: 12345, popularity: 82 };
  assert.deepEqual(buildSpotifyArtistResearch(artist, metadata), { matched: true, values: { socials: { spotify: metadata.url }, musicGenre: ["rock"] } });
  assert.equal(buildSpotifyArtistResearch(artist, { ...metadata, name: "Other" }).matched, false);
  assert.deepEqual(buildSpotifyArtistResearch({ ...artist, musicGenre: ["Existing"], socials: { spotify: metadata.url } }, metadata), { matched: true, values: {} });
});

test("admin capture parses lists and social fields without transferring source notes into public profile values", () => {
  const form = new FormData();
  form.set("aliases", "Alias A\nAlias B\n"); form.set("members", "Member X\nMember Y");
  form.set("spotify", "https://open.spotify.com/artist/example");
  form.set("sourceKind", "artist-response"); form.set("sourceNotes", "Private evidence");
  const values = researchFormValues(form);
  assert.deepEqual(values.aliases, ["Alias A", "Alias B"]);
  assert.deepEqual(values.members, [{ name: "Member X" }, { name: "Member Y" }]);
  assert.deepEqual(values.socials, { spotify: "https://open.spotify.com/artist/example" });
  assert.equal("sourceNotes" in values, false);
  assert.equal(researchSourceFromForm(form).notes, "Private evidence");
});
