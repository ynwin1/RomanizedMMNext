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
  assert.deepEqual(plan.candidates[0].artists.map(a=>[a.id,a.index,a.match,a.needsLink]),[[idA,0,"suggested",true]]);
  assert.deepEqual(plan.candidates[1].artists.map(a=>[a.id,a.index,a.match,a.needsLink]),[[idA,0,"existing",true],[idB,1,"existing",true]]);
  const batch = buildAssociationBatch(plan.candidates);
  assert.deepEqual(batch.artists.map(a=>[a.id,a.mmids]),[[idA,[2]],[idB,[2]]]);
  assert.equal(batch.songs.length,2);
});

test("conflicts and duplicates stay manual while unrelated verified credits and legacy fields can be repaired",()=>{
  const artists=[artist(idA,"Artist","artist",[],["Shared"]),artist(idB,"Band","band",[],["Shared"])];
  const plan=buildArtistAssociationPlan(artists,[
    song(1,[{name:"Shared"}]), song(2,[{name:"Artist",slug:"missing"}]),song(3,[{name:"Wrong",slug:"artist"}]),
    song(4,[{name:"Artist",slug:"artist",artistId:idB}]),song(5,[{name:"Artist"},{name:"Missing"}]),
    song(6,[{name:"Artist"},{name:"Artist",slug:"artist"}]),song(7,[{name:"Artist",unexpected:"legacy"}]),
  ]);
  assert.deepEqual(plan.candidates.map(row=>row.mmid),[5,7]);
  assert.deepEqual(plan.candidates[0].artists.map(a=>a.id),[idA]);
  assert.equal(plan.manualSongs,6);
  assert.match(plan.manual.find(row=>row.mmid===5)!.issues[0], /Missing: No matching artist profile/);
  assert.match(plan.manual.find(row=>row.mmid===6)!.issues[0], /credited more than once/);
});

test("already canonical song with missing reverse reference remains a candidate; complete songs are clean",()=>{
  const plan=buildArtistAssociationPlan([artist(idA,"Artist","artist",[1])],[
    song(1,[{name:"Artist",slug:"artist",artistId:idA}]),song(2,[{name:"Artist",slug:"artist",artistId:idA}]),
  ]);
  assert.equal(plan.cleanSongs,1);
  assert.equal(plan.candidates.length,1);
  assert.equal(plan.candidates[0].artists[0].missingReverse,true);
  assert.equal(plan.candidates[0].artists[0].needsLink,false);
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

test("verified Hlwan Paing links are eligible despite an unrelated unresolved or malformed credit and legacy fields",()=>{
  const artists=[artist(idA,"Hlwan Paing","hlwan-paing",[168,173])];
  const raw=[{name:"Hlwan Paing",slug:"hlwan-paing",_id:"legacy-id"},{name:"Unknown"},null];
  const plan=buildArtistAssociationPlan(artists,[song(168,raw),song(173,[{...raw[0]}, {name:"Conflicting",slug:"broken"}])]);
  assert.deepEqual(plan.candidates.map(row=>row.mmid),[168,173]);
  assert.deepEqual(plan.candidates.map(row=>row.artists.map(a=>[a.id,a.index,a.needsLink,a.match])),[[[idA,0,true,"existing"]],[[idA,0,true,"existing"]]]);
  assert.equal(plan.manualSongs,2);
  assert.equal(raw[0]!.slug,"hlwan-paing");
  assert.equal(raw[0]!._id,"legacy-id");
});

test("scope and artist selection never repair unconfirmed suggestions or other groups",async()=>{
  const artists=[artist(idA,"Artist","artist"),artist(idB,"Band","band")];
  const songs=[song(1,[{name:"Artist",slug:"artist"},{name:"Band"}])];
  const selected=[buildArtistAssociationPlan(artists,songs).candidates[0].key];
  let commits=0;
  const deps={authorize:async()=>({userId:"admin"}),listArtists:async()=>artists,listSongs:async()=>songs,
    commit:async(batch:ArtistAssociationBatch)=>{
      commits++;
      assert.deepEqual(batch.artists.map(a=>a.id),[idA]);
      assert.deepEqual(batch.songs[0].artists.map(a=>a.index),[0]);
    }};
  assert.equal((await applyArtistAssociationRepair(deps,{selected,confirmed:true,scope:"existing",artistId:idB})).repaired,0);
  assert.equal((await applyArtistAssociationRepair(deps,{selected,confirmed:true,scope:"existing"})).repaired,1);
  assert.equal(commits,1);
});

test("credit fingerprint detects changed legacy fields even when revision and target are unchanged",async()=>{
  const artists=[artist(idA,"Artist","artist")];
  const initial=song(1,[{name:"Artist",slug:"artist",_id:"old"}]);
  const selected=[buildArtistAssociationPlan(artists,[initial]).candidates[0].key];
  const result=await applyArtistAssociationRepair({authorize:async()=>({userId:"admin"}),listArtists:async()=>artists,
    listSongs:async()=>[song(1,[{name:"Artist",slug:"artist",_id:"new"}])],
    commit:async()=>{throw Error("must not commit");}},{selected,confirmed:true,scope:"existing"});
  assert.equal(result.repaired,0);
});
