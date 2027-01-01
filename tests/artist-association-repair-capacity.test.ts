import test from "node:test";
import assert from "node:assert/strict";
import Artist from "@/modules/artists/infrastructure/artist.model";
import { repairArtistSongReferences } from "@/modules/artists/infrastructure/artist-association-repair.repository";
const profile = { id:"507f191e810c19729de860ec", slug:"artist", revision:3, mmids:[5000,5001] };
const session = {} as any;
test("association batches guard aggregate reference capacity against a fresh transactional artist revision",async t=>{
  const songs = Array.from({length:4999},(_,index)=>index+1);
  t.mock.method(Artist as any, "findOne", (filter:any)=>{
    assert.deepEqual(filter,{_id:profile.id,slug:profile.slug,mergedInto:null,__v:3});
    return {select:(projection:string)=>{assert.equal(projection,"songs");return {session:(s:any)=>{assert.equal(s,session);return {lean:async()=>({songs})}}}}};
  });
  let writes=0;
  t.mock.method(Artist as any,"updateOne",async(filter:any,update:any,options:any)=>{
    writes++;assert.equal(filter.__v,3);assert.equal(options.session,session);
    assert.deepEqual(update.$addToSet,{songs:{$each:[4999,5000]}});
    return {matchedCount:1};
  });
  await assert.rejects(()=>repairArtistSongReferences(profile,"admin",session),/safety limit/);
  assert.equal(writes,0);
  await repairArtistSongReferences({...profile,mmids:[4999,5000]},"admin",session);
  assert.equal(writes,1);
  t.mock.method(Artist as any,"findOne",()=>({select:()=>({session:()=>({lean:async()=>null})})}));
  await assert.rejects(()=>repairArtistSongReferences(profile,"admin",session),/changed/);
  assert.equal(writes,1);
});
