import test from "node:test";
import assert from "node:assert/strict";
import type {ClientSession} from "mongoose";
import Song from "@/modules/songs/infrastructure/song.model";
import {repairSongArtistLinks} from "@/modules/songs/infrastructure/song-artist-repair.repository";
import {songArtistFingerprint} from "@/modules/songs/domain/song-artist-evidence";

test("legacy credit metadata and unrelated credits are preserved by field-only repair; stale evidence stops the write",async t=>{
  const session={} as ClientSession;
  const legacy: Array<Record<string, unknown>>=[{name:"Hlwan Paing",slug:"hlwan-paing",_id:"legacy"}, {name:"Other",extra:"keep"}];
  const row={mmid:168,revision:2,creditFingerprint:songArtistFingerprint(legacy),patches:[{index:0,slug:"hlwan-paing",artistId:"111111111111111111111111"}]};
  let current=legacy;
  t.mock.method(Song,"findOne", (filter:any)=>{
    assert.deepEqual(filter,{mmid:168,__v:2});
    return {select:()=>({session:(s:ClientSession)=>{assert.equal(s,session);return {lean:async()=>({artistName:current})};}})} as any;
  });
  let writes=0;
  t.mock.method(Song,"updateOne",async(filter:any,update:any,options:any)=>{
    writes++;
    assert.deepEqual(filter,{mmid:168,__v:2});
    assert.deepEqual(update,{$set:{updatedBy:"admin","artistName.0.slug":"hlwan-paing","artistName.0.artistId":"111111111111111111111111"},$inc:{__v:1}});
    assert.equal(options.session,session);
    assert.equal(options.runValidators,true);
    return {matchedCount:1};
  });
  await repairSongArtistLinks(row,"admin",session);
  assert.equal(writes,1);
  current=[{...legacy[0],_id:"changed"},legacy[1]];
  await assert.rejects(repairSongArtistLinks(row,"admin",session),/revision changed/);
  assert.equal(writes,1);
});
