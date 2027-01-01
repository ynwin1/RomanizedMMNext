import test from "node:test";
import assert from "node:assert/strict";
import type { ContentDraftRecord } from "@/modules/content-drafts";
import { IngestionArtistResolutionService } from "@/modules/ingestions/application/ingestion-artist-resolution.service";
import {
  DraftArtistResolutionError,
  IngestionArtistResolutionStateError,
} from "@/modules/ingestions/application/ingestion-artist-resolution.error";

const ingestionId = "507f1f77bcf86cd799439011";
const draftId = "507f191e810c19729de860ea";
const artistId = "507f191e810c19729de860eb";

function draft(overrides: Partial<ContentDraftRecord> = {}): ContentDraftRecord {
  return {
    id: draftId,
    ingestionId,
    identity: { songName: "Song" },
    source: { burmeseLyrics: "စာသား" },
    generated: {
      romanized: "Sa thar.",
      meaning: "Lyrics.",
      about: "About.",
      whenToListen: "When.",
    },
    metadata: { genre: "Pop" },
    artists: [{ kind: "unresolved", name: "Requested Artist" }],
    revision: 4,
    ...overrides,
  };
}

function canonicalArtist() {
  return {
    id: artistId,
    name: "Canonical Artist",
    slug: "canonical-artist",
    imageLink: "https://example.com/artist.jpg",
    type: "Singer",
    musicGenre: ["Pop"],
    songs: [],
    likes: 0,
  };
}

function ingestion(status = "ready_for_review") {
  return {
    id: ingestionId,
    songRequestId: "507f191e810c19729de860ec",
    status,
    revision: 8,
  };
}

test("artist resolution remains directly editable during final review", async () => {
  let currentDraft = draft({
    artists: [
      { kind: "unresolved", name: "Requested Artist" },
      { kind: "unresolved", name: "Second Singer" },
    ],
  });

  const service = new IngestionArtistResolutionService(
    { getById: async () => ingestion() } as any,
    {
      getById: async () => currentDraft,
      update: async (_id: unknown, _revision: unknown, patch: any) => {
        currentDraft = draft({ artists: patch.artists, revision: 5 });
        return currentDraft;
      },
    } as any,
    { getBySlug: async () => canonicalArtist() } as any,
  );

  const result = await service.resolve(ingestionId, {
    draftId,
    draftRevision: 4,
    artistIndex: 1,
    artistSlug: "canonical-artist",
  });

  assert.deepEqual(result.artists[1], {
    kind: "resolved",
    artistId,
    name: "Canonical Artist",
    slug: "canonical-artist",
  });
});

test("final review supports multiple unresolved name-only artists", async () => {
  let currentDraft = draft();
  const service = new IngestionArtistResolutionService(
    { getById: async () => ingestion() } as any,
    {
      getById: async () => currentDraft,
      update: async (_id: unknown, _revision: unknown, patch: any) => {
        currentDraft = draft({ artists: patch.artists, revision: 5 });
        return currentDraft;
      },
    } as any,
    {} as any,
  );

  const result = await service.add(ingestionId, {
    draftId,
    draftRevision: 4,
    artistName: "Featured Singer",
  });

  assert.deepEqual(result.artists, [
    { kind: "unresolved", name: "Requested Artist" },
    { kind: "unresolved", name: "Featured Singer" },
  ]);
});

test("artist list rejects duplicate names and invalid indexes", async () => {
  const duplicate = new IngestionArtistResolutionService(
    { getById: async () => ingestion() } as any,
    { getById: async () => draft() } as any,
    {} as any,
  );

  await assert.rejects(
    () => duplicate.add(ingestionId, {
      draftId,
      draftRevision: 4,
      artistName: "requested artist",
    }),
    DraftArtistResolutionError,
  );

  await assert.rejects(
    () => duplicate.remove(ingestionId, {
      draftId,
      draftRevision: 4,
      artistIndex: 4,
    }),
    DraftArtistResolutionError,
  );
});

test("artist management rejects states before final review/admin input", async () => {
  const service = new IngestionArtistResolutionService(
    { getById: async () => ingestion("awaiting_source") } as any,
    {} as any,
    {} as any,
  );

  await assert.rejects(
    () => service.add(ingestionId, {
      draftId,
      draftRevision: 4,
      artistName: "Artist",
    }),
    IngestionArtistResolutionStateError,
  );
});

test("legacy needs_admin_input drafts remain artist-editable", async () => {
  let currentDraft = draft();
  const service = new IngestionArtistResolutionService(
    { getById: async () => ingestion("needs_admin_input") } as any,
    {
      getById: async () => currentDraft,
      update: async (_id: unknown, _revision: unknown, patch: any) => {
        currentDraft = draft({ artists: patch.artists, revision: 5 });
        return currentDraft;
      },
    } as any,
    {} as any,
  );

  const result = await service.add(ingestionId, {
    draftId,
    draftRevision: 4,
    artistName: "Legacy Featured Singer",
  });

  assert.equal(result.artists.length, 2);
});

test("inline creation is explicit, revision-checked, links a basic profile and preserves a known alias", async () => {
  let current = draft();
  let creations = 0;
  const canonical = { ...canonicalArtist(), aliases: ["Requested Artist"] };
  const service = new IngestionArtistResolutionService(
    { getById: async () => ingestion() } as any,
    {
      getById: async () => current,
      update: async (_id: unknown, revision: number, patch: any) => {
        assert.equal(revision, current.revision);
        current = { ...current, ...patch, revision: current.revision + 1 };
        return current;
      },
    } as any,
    { getBySlug: async () => canonical } as any,
    async (name, actor) => { assert.equal(name, "Requested Artist"); assert.equal(actor, "admin"); creations++; return canonical; },
  );
  await assert.rejects(() => service.createProfile(ingestionId, { draftId, draftRevision: 3, artistIndex: 0 }, "admin"), /changed/);
  assert.equal(creations, 0);
  await service.createProfile(ingestionId, { draftId, draftRevision: 4, artistIndex: 0 }, "admin");
  assert.equal(creations, 1);
  assert.deepEqual(current.artists[0], { kind: "resolved", artistId, slug: "canonical-artist", name: "Requested Artist" });
  await assert.rejects(() => service.createProfile(ingestionId, { draftId, draftRevision: 5, artistIndex: 0 }, "admin"), /unresolved/);
  assert.equal(creations, 1);
});

test("confirm rejects unresolved drafts and stale resolved identity; an explicit reselection may repair a resolved row", async () => {
  let current = draft();
  const canonical = canonicalArtist();
  const service = new IngestionArtistResolutionService(
    { getById: async () => ingestion() } as any,
    { getById: async () => current,
      update: async (_id: unknown, _revision: unknown, patch: any) => { current = { ...current, ...patch, revision: 5 }; return current; },
    } as any,
    { getBySlug: async () => canonical } as any,
  );
  await assert.rejects(() => service.confirm(ingestionId, { draftId }), /Resolve every artist/);
  current = draft({ artists: [{ kind: "resolved", artistId: "507f191e810c19729de860ed", name: canonical.name, slug: canonical.slug }] });
  await assert.rejects(() => service.confirm(ingestionId, { draftId }), /profile changed/);
  await service.resolve(ingestionId, { draftId, draftRevision: 4, artistIndex: 0, artistSlug: canonical.slug });
  assert.equal((await service.confirm(ingestionId, { draftId })).completeness.complete, true);
});
