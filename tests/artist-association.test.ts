import test from "node:test";
import assert from "node:assert/strict";
import {applyArtistAssociationRepair, buildArtistAssociationPlan, buildAssociationBatch, type ArtistAssociationBatch} from "../modules/admin/application/artist-association";
import type {AuditArtist, AuditSong} from "../modules/admin/application/artist-health";
import {buildArtistHealth} from "../modules/admin/application/artist-health";

const idA = "111111111111111111111111", idB = "222222222222222222222222";
const artist = (id:string, name:string, slug:string, songs:number[] = [], aliases:string[] = []):AuditArtist => ({id,name,slug,songs,aliases,revision:2});
const song = (mmid:number, artistName:unknown):AuditSong => ({mmid, songName:`Song ${mmid}`, artistName, revision:1});

test("association preview binds unique names and existing exact slugs to permanent IDs, preserves credited spellings", () => {
  const artists = [artist(idA,"Artist","artist", [1], ["Alias"]), artist(idB,"Band","band")];
  const songs = [song(1,[{name:"Alias"}]),song(2,[{name:"Artist",slug:"artist"},{name:"Band",slug:"band"}])];
  const plan = buildArtistAssociationPlan(artists,songs);
  assert.equal(plan.candidates.length,2);
  assert.deepEqual(plan.candidates[0].after,[{name:"Alias",slug:"artist",artistId:idA}]);
  assert.deepEqual(plan.candidates[1].after,[{name:"Artist",slug:"artist",artistId:idA},{name:"Band",slug:"band",artistId:idB}]);
  const batch = buildAssociationBatch(plan.candidates);
  assert.deepEqual(batch.artists.map(a=>[a.id,a.mmids]),[[idA,[2]],[idB,[2]]]);
  assert.equal(batch.songs.length,2);
});

test("identity conflicts, unknown names, broken slugs, ambiguous names and duplicates remain manual",()=>{
  const artists=[artist(idA,"Artist","artist",[],["Shared"]),artist(idB,"Band","band",[],["Shared"])];
  const plan=buildArtistAssociationPlan(artists,[
    song(1,[{name:"Shared"}]), song(2,[{name:"Artist",slug:"missing"}]),song(3,[{name:"Wrong",slug:"artist"}]),
    song(4,[{name:"Artist",slug:"artist",artistId:idB}]),song(5,[{name:"Artist"},{name:"Missing"}]),
    song(6,[{name:"Artist"},{name:"Artist",slug:"artist"}]),song(7,[{name:"Artist",unexpected:"legacy"}]),
  ]);
  assert.equal(plan.candidates.length,0);
  assert.equal(plan.manualSongs,7);
});

test("already canonical song with missing reverse reference remains a candidate; complete songs are clean",()=>{
  const plan=buildArtistAssociationPlan([artist(idA,"Artist","artist",[1])],[
    song(1,[{name:"Artist",slug:"artist",artistId:idA}]),song(2,[{name:"Artist",slug:"artist",artistId:idA}]),
  ]);
  assert.equal(plan.cleanSongs,1);
  assert.equal(plan.candidates.length,1);
  assert.equal(plan.candidates[0].artists[0].missingReverse,true);
  assert.deepEqual(plan.candidates[0].before,plan.candidates[0].after);
});

test("health distinguishes missing permanent IDs and conflicting IDs",()=>{
  const report=buildArtistHealth([artist(idA,"Artist","artist",[1,2])],[
    song(1,[{name:"Artist",slug:"artist"}]),song(2,[{name:"Artist",slug:"artist",artistId:idB}]),
  ]);
  assert.ok(report.creditGroups.some(group=>group.kind==="missing-artist-id"));
  assert.ok(report.creditGroups.some(group=>group.kind==="identity-mismatch"));
  assert.equal(report.counts.linkedCredits,1);
});

test("apply requires admin and explicit current selection, rejects stale batch before transaction",async()=>{
  const artists=[artist(idA,"Artist","artist")],songs=[song(1,[{name:"Artist"}])];
  let reads=0, commits=0;
  const deps={
    authorize:async()=>({userId:"admin"}),
    listArtists:async()=>{reads++;return artists;},
    listSongs:async()=>{reads++;return songs;},
    commit:async(_batch:ArtistAssociationBatch,_actor:string)=>{commits++;},
  };
  const key=buildArtistAssociationPlan(artists,songs).candidates[0].key;
  await assert.rejects(applyArtistAssociationRepair({...deps,authorize:async()=>{throw Error("denied");}},{selected:[key],confirmed:true}),/denied/);
  assert.equal(reads,0);
  assert.equal((await applyArtistAssociationRepair(deps,{selected:[key],confirmed:false})).repaired,0);
  songs[0].revision=2;
  assert.equal((await applyArtistAssociationRepair(deps,{selected:[key],confirmed:true})).repaired,0);
  assert.equal(commits,0);
  const newKey=buildArtistAssociationPlan(artists,songs).candidates[0].key;
  const result=await applyArtistAssociationRepair({...deps,commit:async(batch,actor)=>{
    assert.equal(actor,"admin");
    assert.equal(batch.songs[0].revision,2);
    assert.deepEqual(batch.artists[0].mmids,[1]);
    commits++;
  }},{selected:[newKey],confirmed:true});
  assert.equal(result.repaired,1);
  assert.equal(commits,1);
});

test("transaction failures propagate and are never reported as a successful repair",async()=>{
  const artists=[artist(idA,"Artist","artist")],songs=[song(1,[{name:"Artist"}])];
  const key=buildArtistAssociationPlan(artists,songs).candidates[0].key;
  await assert.rejects(applyArtistAssociationRepair({
    authorize:async()=>({userId:"admin"}),listArtists:async()=>artists,listSongs:async()=>songs,
    commit:async()=>{throw Error("transaction aborted");},
  },{selected:[key],confirmed:true}),/transaction aborted/);
});
