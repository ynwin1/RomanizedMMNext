import test from "node:test";
import assert from "node:assert/strict";
import { ArtistType } from "@/modules/artists/domain/artist.types";
import Artist from "@/modules/artists/infrastructure/artist.model";
import { MongoArtistRepository } from "@/modules/artists/infrastructure/artist.repository";
import { DuplicateArtistError } from "@/modules/artists/application/artist-write.error";

const database = require("@/infrastructure/database/mongodb") as typeof import("@/infrastructure/database/mongodb");
const content = {
  name: "Artist",
  imageLink: "https://example.com/artist.jpg",
  type: ArtistType.Singer,
  musicGenre: ["Pop"],
  songs: [17],
};
type WriteModel = {
  create: (input: unknown) => Promise<unknown>;
  findOne: (filter: unknown) => { lean: () => Promise<unknown> };
  findOneAndUpdate: (filter: unknown, update: unknown, options: unknown) => { lean: () => Promise<unknown> };
};
const model = Artist as unknown as WriteModel;

test("artist repository create maps canonical entity and translates duplicate slugs", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "create", async (input: unknown) => ({
    toObject: () => ({ _id: "a1", likes: 0, ...(input as object) }),
  }));
  const repo = new MongoArtistRepository();
  const created = await repo.create({ slug: "artist", ...content }, "admin-1");
  assert.equal(created.id, "a1");
  assert.equal(created.slug, "artist");
  assert.equal(created.updatedBy, "admin-1");

  t.mock.method(model, "create", async () => { throw { code: 11000, keyPattern: { slug: 1 } }; });
  await assert.rejects(() => repo.create({ slug: "artist", ...content }), DuplicateArtistError);
});

test("artist repository does not disguise unrelated duplicate keys as duplicate slugs", async t => {
  t.mock.method(database, "default", async () => {});
  const error = { code: 11000, keyPattern: { name: 1 } };
  t.mock.method(model, "create", async () => { throw error; });
  await assert.rejects(() => new MongoArtistRepository().create({ slug: "artist", ...content }), value => value === error);
});

test("artist edit reads use revision zero for legacy records and return null when missing", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOne", () => ({
    lean: async () => ({ _id: "a1", slug: "artist", likes: 0, ...content }),
  }));
  assert.equal((await new MongoArtistRepository().findForEdit("artist"))?.revision, 0);

  t.mock.method(model, "findOne", () => ({ lean: async () => null }));
  assert.equal(await new MongoArtistRepository().findForEdit("missing"), null);
});

test("artist update is atomic, validates, never upserts, clears optional fields and preserves slug/likes", async t => {
  t.mock.method(database, "default", async () => {});
  let filter: unknown, update: unknown, options: unknown;
  t.mock.method(model, "findOneAndUpdate", (f: unknown, u: unknown, o: unknown) => {
    filter = f;
    update = u;
    options = o;
    return { lean: async () => ({ _id: "a1", slug: "artist", likes: 9, ...content }) };
  });

  const repo = new MongoArtistRepository();
  const saved = await repo.update("artist", 2, content, "admin-1");
  assert.equal(saved?.slug, "artist");
  assert.deepEqual(filter, { slug: "artist", mergedInto: null, __v: 2 });
  assert.deepEqual(options, { new: true, runValidators: true, upsert: false });

  const mutation = update as { $set: Record<string, unknown>; $unset: Record<string, number>; $inc: object };
  assert.deepEqual(mutation.$set, { ...content, updatedBy: "admin-1" });
  assert.equal(mutation.$unset.bannerLink, 1);
  assert.equal(mutation.$unset.socials, 1);
  assert.deepEqual(mutation.$inc, { __v: 1 });
  assert.equal(Object.hasOwn(mutation.$set, "slug"), false);
  assert.equal(Object.hasOwn(mutation.$set, "likes"), false);

  await repo.update("artist", 0, { ...content, bannerLink: "https://example.com/banner.jpg" });
  assert.deepEqual(filter, { slug: "artist", mergedInto: null, $or: [{ __v: 0 }, { __v: { $exists: false } }] });
  assert.equal((update as typeof mutation).$unset.bannerLink, undefined);
});

test("artist repository returns null when optimistic update does not match", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOneAndUpdate", () => ({ lean: async () => null }));
  assert.equal(await new MongoArtistRepository().update("artist", 2, content), null);
});


test("publishing adds song reference idempotently with addToSet and advances revision", async t => {
  t.mock.method(database, "default", async () => {});
  let filterSeen: unknown;
  let updateSeen: unknown;
  let optionsSeen: unknown;

  t.mock.method(model, "findOneAndUpdate", (filter: unknown, update: unknown, options: unknown) => {
    filterSeen = filter;
    updateSeen = update;
    optionsSeen = options;
    return {
      lean: async () => ({
        _id: "a1",
        slug: "artist",
        likes: 0,
        ...content,
        songs: [17, 200],
        updatedBy: "admin-1",
      }),
    };
  });

  const saved = await new MongoArtistRepository().addSongReference("artist", 200, "admin-1");
  assert.equal(saved?.songs.includes(200), true);
  assert.deepEqual(filterSeen, { slug: "artist", mergedInto: null });
  assert.deepEqual(updateSeen, {
    $addToSet: { songs: 200 },
    $set: { updatedBy: "admin-1" },
    $inc: { __v: 1 },
  });
  assert.deepEqual(optionsSeen, { new: true, runValidators: true, upsert: false });
});

test("artist catalogue and admin search include names, aliases, and slugs, with literal matching", async t => {
  t.mock.method(database, "default", async () => {});
  let filter: unknown;
  const chain = {
    sort() { return this; }, skip() { return this; }, limit() { return this; }, select() { return this; },
    async lean() { return []; },
  };
  const read = Artist as unknown as { find: (filter: unknown) => unknown; countDocuments: (filter: unknown) => unknown };
  t.mock.method(read, "find", (value: unknown) => { filter = value; return chain; });
  t.mock.method(read, "countDocuments", async (value: unknown) => { assert.deepEqual(value, filter); return 0; });
  const repo = new MongoArtistRepository();
  for (const search of [() => repo.listCatalogue(1, 10, "A.*"), () => repo.listAdmin({ page: 1, limit: 10, q: "A.*" })]) {
    await search();
    const clauses = (filter as { $or: Array<Record<string, RegExp>> }).$or;
    assert.deepEqual(new Set(clauses.flatMap(clause => Object.keys(clause))), new Set(["name", "nameMy", "aliases", "slug"]));
    for (const clause of clauses) {
      const pattern = Object.values(clause)[0];
      assert.ok(pattern.test("A.*"));
      assert.equal(pattern.test("Anything"), false);
    }
  }
});

test("minimal artist model validates without fictitious photo, artist type, or genre", () => {
  const artist = new Artist({ name: "Independent artist", slug: "independent-artist" });
  assert.equal(artist.validateSync(), undefined);
  assert.deepEqual(artist.musicGenre, []);
  assert.deepEqual(artist.songs, []);
  assert.equal(artist.imageLink, undefined);
  assert.equal(artist.type, undefined);
});
