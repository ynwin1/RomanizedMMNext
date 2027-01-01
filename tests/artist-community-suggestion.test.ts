import test from "node:test";
import assert from "node:assert/strict";
import { ArtistCommunitySuggestionService, parseCommunityArtistSuggestion } from "@/modules/artists/application/artist-community-suggestion";
import { communityQuotaKeys, COMMUNITY_ACTOR_LIMIT, COMMUNITY_UNKNOWN_LIMIT } from "@/modules/artists/infrastructure/artist-community-rate-limit";

const base = { field:"musicGenre", value:"Rock\nJazz", sourceUrl:"https://example.com/artist", context:"Public interview", confirmed:true };
test("public correction converts one safe sourced field into a pending research input", () => {
  assert.deepEqual(parseCommunityArtistSuggestion(base), { values:{ musicGenre:["Rock","Jazz"] },
    source:{ kind:"community",url:base.sourceUrl,notes:base.context } });
  assert.deepEqual(parseCommunityArtistSuggestion({...base,field:"members",value:"A\nB"}).values,{members:[{name:"A"},{name:"B"}]});
  assert.deepEqual(parseCommunityArtistSuggestion({...base,field:"socials.spotify",value:"https://open.spotify.com/artist/a"}).values,
    {socials:{spotify:"https://open.spotify.com/artist/a"}});
});
test("public corrections reject identity mutation, images, fabricated attribution, unsafe URLs and invalid input", () => {
  for(const value of [{...base,field:"slug"},{...base,field:"name"},{...base,field:"songs"},{...base,field:"imageLink"},
    {...base,source:{kind:"artist-response"}},{...base,confirmed:false},{...base,value:" "},{...base,sourceUrl:"javascript:alert(1)"},
    {...base,sourceUrl:"https://user:pass@example.com/artist"},{...base,field:"socials.spotify",value:"javascript:alert(1)"},
    {...base,value:"x".repeat(6001)}]) assert.throws(()=>parseCommunityArtistSuggestion(value));
});
test("community service validates before quota, throttles, and stages only after allowed", async () => {
  let quota=0,writes=0,allowed=false;
  const service = new ArtistCommunitySuggestionService({
    quota:async()=>{quota++;return allowed;},
    stage:async(slug,input,actor)=>{assert.equal(slug,"artist");assert.equal(actor,"community");assert.equal((input as any).source.kind,"community");writes++;return [];}
  });
  await assert.rejects(()=>service.submit("artist",{...base,field:"songs"}));
  assert.equal(quota,0);assert.equal(writes,0);
  assert.deepEqual(await service.submit("artist",base),{accepted:false,reason:"rate-limit"});
  assert.equal(writes,0);
  allowed=true;
  assert.deepEqual(await service.submit("artist",base),{accepted:true});
  assert.equal(writes,1);
});
test("rate keys protect raw identity and ignore spoofable forwarded headers off Vercel", () => {
  const now=10_000_000, a=new Headers({"x-forwarded-for":"1.2.3.4","x-vercel-forwarded-for":"2.3.4.5"});
  const b=new Headers({"x-vercel-forwarded-for":"9.8.7.6"});
  const unknown=communityQuotaKeys(a,"secret",false,now);
  assert.equal(unknown.actorKey,communityQuotaKeys(b,"secret",false,now).actorKey);
  assert.equal(unknown.actorLimit,COMMUNITY_UNKNOWN_LIMIT);
  const known=communityQuotaKeys(a,"secret",true,now);
  assert.equal(known.actorLimit,COMMUNITY_ACTOR_LIMIT);
  assert.notEqual(known.actorKey,communityQuotaKeys(b,"secret",true,now).actorKey);
  assert.ok(!known.actorKey.includes("2.3.4.5"));
  assert.notEqual(known.globalKey,communityQuotaKeys(a,"secret",true,now+3600000).globalKey);
  assert.throws(()=>communityQuotaKeys(a,"",true,now));
});

test("rate bucket uses an atomic capacity predicate and fails closed on a full bucket", async t => {
  const mongoose = require("mongoose");
  const database = require("@/infrastructure/database/mongodb");
  t.mock.method(database,"default",async()=>{});
  const {consumeCommunityBucket} = require("@/modules/artists/infrastructure/artist-community-rate-limit");
  const bucket = mongoose.models.ArtistCommunityRateBucket;
  const expiresAt = new Date(10_000_000);
  t.mock.method(bucket,"findOneAndUpdate",async(filter:any,update:any,options:any)=>{
    assert.deepEqual(filter,{_id:"bucket",count:{$lt:8}});
    assert.deepEqual(update,{$inc:{count:1},$setOnInsert:{expiresAt}});
    assert.equal(options.upsert,true);
    return {count:1};
  });
  assert.equal(await consumeCommunityBucket("bucket",8,expiresAt),true);
  t.mock.method(bucket,"findOneAndUpdate",async()=>{throw Object.assign(new Error("duplicate key"),{code:11000});});
  assert.equal(await consumeCommunityBucket("bucket",8,expiresAt),false);
  t.mock.method(bucket,"findOneAndUpdate",async()=>{throw new Error("Database unavailable");});
  await assert.rejects(()=>consumeCommunityBucket("bucket",8,expiresAt),/unavailable/);
});
