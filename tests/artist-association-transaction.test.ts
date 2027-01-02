import test from "node:test";
import assert from "node:assert/strict";
import type { ClientSession } from "mongoose";
import { commitArtistAssociationBatch } from "../modules/admin/infrastructure/artist-association-transaction";
import type { ArtistAssociationBatch } from "../modules/admin/application/artist-association";
const database = require("@/infrastructure/database/catalogue-transaction") as typeof import("@/infrastructure/database/catalogue-transaction");
const artists = require("@/modules/artists") as typeof import("@/modules/artists");
const songs = require("@/modules/songs") as typeof import("@/modules/songs");

const profile = {id:"111111111111111111111111",name:"Artist",slug:"artist",revision:1,mmids:[1]};
const batch:ArtistAssociationBatch = {artists:[profile],songs:[{
  key:"key",mmid:1,title:"Song",revision:2,creditFingerprint:"fingerprint",artists:[{...profile,index:0,missingReverse:true,needsLink:true,match:"suggested"}],
}]};

test("repair operations share a single session, are sequential and abort without fallback",async t=>{
  const session={} as ClientSession,calls:string[]=[];
  t.mock.method(database,"withCatalogueTransaction",async(work:(s:ClientSession)=>Promise<unknown>)=>{
    calls.push("begin");
    try{const result=await work(session);calls.push("commit");return result;}catch(error){calls.push("abort");throw error;}
  });
  // Public module re-exports are immutable getter bindings, mock the underlying functions instead.
  const artistRepo = require("@/modules/artists/infrastructure/artist-association-repair.repository") as typeof import("@/modules/artists/infrastructure/artist-association-repair.repository");
  const songRepo = require("@/modules/songs/infrastructure/song-artist-repair.repository") as typeof import("@/modules/songs/infrastructure/song-artist-repair.repository");
  t.mock.method(artistRepo,"repairArtistSongReferences",async(_row:unknown,actor:string,s:ClientSession)=>{assert.equal(actor,"admin");assert.equal(s,session);calls.push("artist");});
  t.mock.method(songRepo,"repairSongArtistLinks",async(row:Parameters<typeof songRepo.repairSongArtistLinks>[0],actor:string,s:ClientSession)=>{assert.equal(actor,"admin");assert.equal(s,session);assert.deepEqual(row.patches,[{index:0,slug:"artist",artistId:profile.id}]);calls.push("song");throw Error("stale");});
  assert.equal(typeof artists.repairArtistSongReferences,"function");
  assert.equal(typeof songs.repairSongArtistLinks,"function");
  await assert.rejects(commitArtistAssociationBatch(batch,"admin"),/stale/);
  assert.deepEqual(calls,["begin","artist","song","abort"]);
});
