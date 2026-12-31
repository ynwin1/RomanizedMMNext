import test from "node:test";
import assert from "node:assert/strict";
import { relatedSongFilter, RELATED_SONG_LIMIT } from "@/modules/songs/application/related-songs";

test("resolved artist matches canonical slug or an exact legacy name without a conflicting slug", () => {
  const filter = relatedSongFilter([{name: "A+B (Band)", slug: "a-b"}], 17);
  assert.deepEqual(filter, {
    mmid: { $ne: 17 },
    $or: [
      {"artistName.slug": {$in: ["a-b"]}},
      {artistName: {$elemMatch: {
        name: {$in: [/^A\+B \(Band\)$/i]},
        slug: {$in: [null, ""]},
      }}},
    ],
  });
  const literal = /^A\+B \(Band\)$/i;
  assert.ok(literal.test("a+b (band)"));
  assert.ok(!literal.test("Another A+B (Band)"));
  assert.ok(!literal.test("AAAB (Band)"));
});

test("collaborations deduplicate slugs and include exact name-only credits", () => {
  const filter = relatedSongFilter([
    { name: "Artist A", slug: "artist-a" },
    { name: "Artist A", slug: "artist-a" },
    { name: "Artist B" }, { name: "Artist B" }, { name: " " },
  ], 18);
  assert.deepEqual(filter, {
    mmid: {$ne: 18},
    $or: [
      {"artistName.slug": {$in: ["artist-a"]}},
      {artistName: {$elemMatch: {name: {$in: [/^Artist A$/i]}, slug: {$in: [null, ""]}}}},
      {"artistName.name": {$in: [/^Artist B$/i]}},
    ],
  });
  assert.equal(RELATED_SONG_LIMIT, 4);
});

test("missing artist credits and invalid current IDs skip the related-song read", () => {
  assert.equal(relatedSongFilter([], 1), null);
  assert.equal(relatedSongFilter([{name: "  ", slug: " "}], 1), null);
  for (const id of [0, -1, Infinity, 1.1]) {
    assert.equal(relatedSongFilter([{name: "Artist"}], id), null);
  }
});
