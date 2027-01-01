import test from "node:test";
import assert from "node:assert/strict";
import { planMinimalArtist, searchArtistIdentities } from "@/modules/artists/application/artist-identity";
import { resolveSongArtistCredits, sameArtistCredits } from "@/modules/songs/application/song-artist-resolution";
import { SongArtistResolutionError } from "@/modules/songs/application/song-write.error";

const eg = { id: "507f191e810c19729de860ec", name: "Eternal Gosh", slug: "eternal-gosh", aliases: ["EG"], nameMy: "ဂေါ့ရှ်" };
const team = { id: "507f191e810c19729de860ed", name: "Team 143", slug: "team-143" };
const artists = [eg, team];

test("exact aliases and Burmese names bind stable identity without overwriting credited spelling", () => {
  assert.deepEqual(resolveSongArtistCredits([{ name: " EG " }, { name: "Team 143", slug: team.slug }], artists), [
    { name: " EG ", slug: eg.slug, artistId: eg.id },
    { name: "Team 143", slug: team.slug, artistId: team.id },
  ]);
  assert.equal(resolveSongArtistCredits([{ name: eg.nameMy }], artists)[0].artistId, eg.id);
  assert.equal(searchArtistIdentities(artists, "EG")[0].id, eg.id);
  assert.equal(searchArtistIdentities(artists, "143")[0].id, team.id);
});

test("missing, ambiguous, contradictory and duplicate credits fail closed", () => {
  for (const credits of [
    [{ name: "Unknown" }],
    [{ name: "EG", slug: team.slug }],
    [{ name: "EG", slug: eg.slug, artistId: team.id }],
    [{ name: "EG", slug: "missing" }],
    [{ name: "EG" }, { name: eg.name }],
    [{ name: "Gosh" }],
  ]) assert.throws(() => resolveSongArtistCredits(credits, artists), SongArtistResolutionError);
  const duplicate = { ...team, aliases: ["EG"] };
  assert.throws(() => resolveSongArtistCredits([{ name: "EG" }], [eg, duplicate]), SongArtistResolutionError);
  assert.equal(resolveSongArtistCredits([{ name: "EG", slug: eg.slug }], [eg, duplicate])[0].artistId, eg.id);
});

test("minimal creation reuses exact identity and reserves deterministic conflict-safe slugs", () => {
  assert.deepEqual(planMinimalArtist(artists, "  eg  "), { kind: "existing", artist: eg });
  assert.deepEqual(planMinimalArtist(artists, "New Singer"), { kind: "create", artist: { name: "New Singer", slug: "new-singer" } });
  const burmese = planMinimalArtist(artists, "မြန်မာ");
  assert.equal(burmese.kind, "create");
  assert.match(burmese.artist.slug, /^artist-[a-f0-9]{16}$/);
  const conflict = planMinimalArtist([{ ...team, slug: "new-singer" }], "New Singer");
  assert.match(conflict.artist.slug, /^new-singer-[a-f0-9]{16}$/);
  assert.throws(() => planMinimalArtist([eg, { ...team, aliases: ["EG"] }], "EG"), /Multiple/);
});

test("legacy credit preservation compares all identity fields and order", () => {
  const prior = [{ name: "Old" }, { name: "EG", slug: eg.slug, artistId: eg.id }];
  assert.equal(sameArtistCredits(prior, [{ name: "Old", slug: "" }, prior[1]]), true);
  assert.equal(sameArtistCredits(prior, [prior[1], prior[0]]), false);
  assert.equal(sameArtistCredits(prior, [prior[0], { ...prior[1], artistId: team.id }]), false);
});
