import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("song catalogue has responsive cards with a single primary link", () => {
  const card = readFileSync("app/components/catalogue/SongCard.tsx", "utf8");
  const page = readFileSync("app/(pages)/[locale]/(songs)/song-catalogue/page.tsx", "utf8");
  assert.match(card, /<Link href={songURL}/);
  assert.doesNotMatch(card, /<button/);
  assert.match(card, /song.artistName.map\(artist => artist.name\).join/);
  assert.match(page, /grid-cols-2/);
  assert.match(page, /parseCatalogueParams\("songs", await searchParams\)/);
});
test("artist discovery is accessible and does not require profile biographies", () => {
  const card = readFileSync("app/components/catalogue/ArtistCard.tsx", "utf8");
  assert.match(card, /aria-expanded={expanded}/);
  assert.match(card, /<Link href={`\/\$\{locale\}\/artist\/\$\{artist.slug\}`}/);
  assert.match(card, /songs.length \?/);
  assert.doesNotMatch(card, /bg-gradient/);
});

test("artist catalogue searches all records, preserves pagination, and has an empty state", () => {
  const page = readFileSync("app/(pages)/[locale]/(artists)/artist-catalogue/page.tsx", "utf8");
  const repository = readFileSync("modules/songs/infrastructure/artist-catalogue-coverage.repository.ts", "utf8");
  const search = readFileSync("app/components/catalogue/CatalogueSearch.tsx", "utf8");
  assert.match(page, /mode="artists"/);
  assert.match(page, /grid-cols-1 gap-4 lg:grid-cols-2/);
  assert.match(page, /No artists found/);
  assert.match(page, /getCatalogue\(options\)/);
  assert.match(page, /name="coverage"/);
  assert.match(page, /name="sort"/);
  assert.match(repository, /listArtistCatalogueProfiles\(\)/);
  assert.match(repository, /select\("mmid songName artistName -_id"\)/);
  assert.match(repository, /buildArtistCatalogueCoverage/);
  assert.match(search, /params\.set\("page", "1"\)/);
});
