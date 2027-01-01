import test from "node:test";
import assert from "node:assert/strict";
import { ARTIST_HEALTH_RECORD_LIMIT, ArtistHealthLimitError, buildArtistHealth, loadArtistHealth, normalizeAuditName, type AuditArtist } from "../modules/admin/application/artist-health";

const profile = (id: string, name: string, slug: string, songs: unknown = []): AuditArtist => ({
  id, name, slug, songs, type: "Band", imageLink: "https://example.com/artist.jpg",
  biography: "English", biographyMy: "မြန်မာ", musicGenre: ["Rock"], socials: { spotify: "https://example.com/artist" },
});

test("classifies exact linked, missing, name-only, ambiguous and broken credits without guessing identities", () => {
  const report = buildArtistHealth([
    profile("1", "Team A", "team-a", [1, 3]),
    profile("2", "Shared name", "shared-one"),
    profile("3", "Shared Name", "shared-two"),
  ], [
    { mmid: 1, songName: "One", artistName: [{ name: "Team A", slug: "team-a" }, { name: "Missing Artist" }] },
    { mmid: 2, songName: "Two", artistName: [{ name: " missing  artist " }, { name: "TEAM A" }, { name: "Shared Name" }] },
    { mmid: 3, songName: "Three", artistName: [{ name: "Team A", slug: "gone" }] },
    { mmid: 4, songName: "Four", artistName: [{ name: "Other", slug: "team-a" }, { name: "Team A", slug: "team-a" }] },
  ]);
  assert.equal(report.counts.artists, 3);
  assert.equal(report.counts.totalCredits, 8);
  assert.equal(report.counts.linkedCredits, 3);
  assert.equal(report.counts.creditNames, 4);
  assert.equal(report.counts.missingProfileNames, 1);
  assert.equal(report.counts.songsNeedingReview, 4);
  assert.equal(report.counts.artistsWithoutLinkedSongs, 2);
  assert.equal(report.counts.duplicateGroups, 1);
  const issues = report.creditGroups;
  assert.deepEqual(new Set(issues.map(g => g.kind)), new Set([
    "missing-profile-candidate", "name-only-match", "ambiguous-name", "broken-slug", "name-mismatch", "duplicate-credit",
  ]));
  assert.equal(issues.find(g => g.kind === "missing-profile-candidate")?.count, 2);
  assert.equal(issues.find(g => g.kind === "ambiguous-name")?.candidates.length, 2);
  assert.deepEqual(report.referenceIssues.map(r => [r.kind, r.mmid]), [["reverse-without-link", 3], ["missing-reverse", 4]]);
  assert.equal(report.profiles[0].linkedSongs, 2);
});

test("handles malformed legacy records, duplicate slugs, repeated and dangling reverse IDs", () => {
  const report = buildArtistHealth([
    profile("1", "Artist", "same", [99, 99, "1", null, 1]),
    profile("2", "Another", "same"),
    { id: "3", name: " ", slug: "", imageLink: "not a URL", songs: "bad" },
  ], [
    { mmid: 1, artistName: [{ name: "Artist", slug: "same" }, null, { name: "" }] },
    { mmid: 2, artistName: null },
    { mmid: "not a number", artistName: [{ name: "Missing" }] },
  ]);
  assert.equal(report.counts.linkedCredits, 0);
  assert.equal(report.counts.invalidSongIds, 1);
  assert.equal(report.counts.songsWithoutCredits, 1);
  assert.equal(report.counts.duplicateGroups, 1);
  assert.equal(report.counts.missingPhoto, 1);
  assert.equal(report.counts.missingBiography, 1);
  assert.equal(report.counts.missingSocials, 1);
  assert.deepEqual(report.referenceIssues.map(r => r.kind), [
    "stale-reverse", "duplicate-reverse", "invalid-reverse", "invalid-reverse", "reverse-without-link", "invalid-reverse",
  ]);
  assert.ok(report.creditGroups.some(g => g.kind === "ambiguous-slug"));
  assert.ok(report.profiles[2].missing.includes("Valid slug"));
});

test("normalizes only conservative name variants and does not conflate punctuation or different Burmese names", () => {
  assert.equal(normalizeAuditName("  TEAM   143 "), "team 143");
  assert.equal(normalizeAuditName("Cafe\u0301"), normalizeAuditName("Café"));
  assert.notEqual(normalizeAuditName("Team-143"), normalizeAuditName("Team 143"));
  assert.notEqual(normalizeAuditName("အောင်"), normalizeAuditName("အောင်အောင်"));
  assert.equal(normalizeAuditName(null), "");
});

test("a clean catalogue and zero records yield correct non-speculative counts", () => {
  const report = buildArtistHealth([profile("1", "Artist", "artist", [1])], [
    { mmid: 1, songName: "Song", artistName: [{ name: "Artist", slug: "artist" }] },
  ]);
  assert.equal(report.counts.songsNeedingReview, 0);
  assert.equal(report.counts.linkedCredits, 1);
  assert.equal(report.referenceIssues.length, 0);
  assert.deepEqual(report.profiles[0].missing, []);
  const empty = buildArtistHealth([], []);
  assert.equal(empty.counts.artists, 0);
  assert.equal(empty.counts.totalCredits, 0);
  assert.equal(empty.counts.linkedCredits, 0);
});

test("authorizes before either read and fails closed on scan limits or read errors", async () => {
  let reads = 0;
  const listArtists = async (limit: number) => { reads++; assert.equal(limit, ARTIST_HEALTH_RECORD_LIMIT + 1); return []; };
  const listSongs = async (limit: number) => { reads++; assert.equal(limit, ARTIST_HEALTH_RECORD_LIMIT + 1); return []; };
  await assert.rejects(loadArtistHealth({ authorize: async () => { throw Error("denied"); }, listArtists, listSongs }), /denied/);
  assert.equal(reads, 0);
  assert.equal((await loadArtistHealth({ authorize: async () => {}, listArtists, listSongs })).counts.songs, 0);
  assert.equal(reads, 2);
  await assert.rejects(loadArtistHealth({ authorize: async () => {}, listArtists: async () => Array.from({ length: ARTIST_HEALTH_RECORD_LIMIT + 1 }, (_, i) => ({ id: String(i) })), listSongs }), ArtistHealthLimitError);
  await assert.rejects(loadArtistHealth({ authorize: async () => {}, listArtists, listSongs: async () => { throw Error("read failed"); } }), /read failed/);
});


test("artist health recognizes reviewed Burmese names and aliases without guessing identity", () => {
  const report = buildArtistHealth([
    { ...profile("1", "Artist", "artist", [1]), nameMy: "မြန်မာ", aliases: ["Alt Name", "Artist"] },
    { ...profile("2", "Other", "other"), aliases: ["ALT NAME"] },
  ], [
    { mmid: 1, songName: "Linked", artistName: [{ name: "မြန်မာ", slug: "artist" }] },
    { mmid: 2, songName: "Unlinked", artistName: [{ name: "alt name" }] },
  ]);
  assert.equal(report.counts.linkedCredits, 1);
  assert.equal(report.creditGroups.length, 1);
  assert.equal(report.creditGroups[0].kind, "ambiguous-name");
  assert.equal(report.creditGroups[0].candidates.length, 2);
  assert.equal(report.duplicates.length, 1);
});
