import test from "node:test";
import assert from "node:assert/strict";
import { ArtistIntakeSchema, createArtistInviteSecret, hashArtistInviteToken, inviteIsOpen, nextInviteFollowUp, intakeResearchCandidates, type ArtistInvite } from "@/modules/artists/application/artist-intake";
import { submitArtistInvitationTransaction, readArtistInvitation } from "@/modules/artists/infrastructure/artist-intake.repository";
import Artist from "@/modules/artists/infrastructure/artist.model";
import Invite from "@/modules/artists/infrastructure/artist-intake.model";
import Suggestion from "@/modules/artists/infrastructure/artist-research.model";

const now = new Date("2026-12-31T00:00:00Z");
const day = 86_400_000;
const id = "507f191e810c19729de860ec";
const artistId = "507f191e810c19729de860ed";
const invite: ArtistInvite = { id, artistId, artistSlug: "artist", artistName: "Artist", status: "open", expiresAt: new Date(now.getTime() + day * 30), createdAt: now, createdBy: "admin" };
const input = { values: { nameMy: "မြန်မာ", biography: "Artist biography", socials: { spotify: "https://open.spotify.com/artist/example" } },
  authorized: true as const, publicationConsent: true as const, notes: "Private context" };

test("invitation secret is high entropy, hashed, expires in 30 days, with manual seven-day follow-up", () => {
  const a = createArtistInviteSecret(now), b = createArtistInviteSecret(now);
  assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a.token,b.token);
  assert.match(a.tokenHash,/^[a-f0-9]{64}$/);
  assert.equal(hashArtistInviteToken(a.token), a.tokenHash);
  assert.equal(a.expiresAt.getTime(), now.getTime() + day * 30);
  assert.throws(() => hashArtistInviteToken({ $ne: null }));
  assert.equal(inviteIsOpen(invite,now),true);
  assert.equal(inviteIsOpen(invite,invite.expiresAt),false);
  assert.equal(inviteIsOpen({ ...invite,status:"submitted" },now),false);
  assert.equal(nextInviteFollowUp(now,invite.expiresAt)?.getTime(),now.getTime()+day*7);
  assert.equal(nextInviteFollowUp(now,new Date(now.getTime()+day*6)),undefined);
});

test("intake enforces authorization, consent, bounded public fields, no invented identity or private notes in values", () => {
  for (const bad of [{ ...input, authorized: false }, { ...input, publicationConsent: false }, { ...input, values: {} },
    { ...input, values: { slug: "injected" } }, { ...input, values: { biography: "a".repeat(50001) } }, { ...input, sourceUrl: "javascript:alert(1)" }])
    assert.equal(ArtistIntakeSchema.safeParse(bad).success,false);
  const fields = intakeResearchCandidates(invite, 4,input);
  assert.equal(fields.length,3);
  assert.ok(fields.every(field => field.artistId === artistId && field.baseRevision === 4 && field.source.kind === "artist-response" && field.source.submissionId === id && field.createdBy === "artist-invite:"+id));
  assert.ok(fields.every(field => field.source.notes?.includes("Private context") && field.value !== input.notes));
  assert.equal(fields[0].fingerprint, intakeResearchCandidates(invite,4,input)[0].fingerprint);
});

test("read invite exposes only artist name and requires an open unexpired hash", async t => {
  const database = require("@/infrastructure/database/mongodb");
  t.mock.method(database,"default",async () => {});
  const token = createArtistInviteSecret(now);
  t.mock.method(Invite as any,"findOne",(filter:any) => {
    assert.deepEqual(filter,{ tokenHash:token.tokenHash,status:"open",expiresAt:{$gt:now} });
    return {lean:async () => ({...invite,_id:id,tokenHash:token.tokenHash})};
  });
  t.mock.method(Artist as any,"findOne",(filter:any) => {
    assert.deepEqual(filter,{_id:artistId,slug:"artist",mergedInto:null});
    return {select:()=>({lean:async()=>({name:"Artist",biography:"Unneeded"})})};
  });
  assert.deepEqual(await readArtistInvitation(token.token,now),{artistName:"Artist"});
});

test("one-use submission consumes invite and stages all candidates in the same transaction", async t => {
  const session = {} as any, hash = createArtistInviteSecret(now).tokenHash;
  t.mock.method(Invite as any,"findOne",(filter:any) => {
    assert.deepEqual(filter,{tokenHash:hash,status:"open",expiresAt:{$gt:now}});
    return {session:(s:any)=>{assert.equal(s,session);return {lean:async()=>({...invite,_id:id})}}};
  });
  t.mock.method(Artist as any,"findOne",(filter:any) => {
    assert.deepEqual(filter,{_id:artistId,slug:"artist",mergedInto:null});
    return {select:()=>({session:(s:any)=>{assert.equal(s,session);return {lean:async()=>({name:"Artist",__v:4})}}})};
  });
  t.mock.method(Invite as any,"updateOne",async(filter:any,update:any,options:any)=>{
    assert.equal(filter.status,"open"); assert.equal(update.$set.status,"submitted");
    assert.equal(options.session,session);return {matchedCount:1};
  });
  let staged = 0;
  t.mock.method(Suggestion as any,"insertMany",async(values:any[],options:any)=>{
    staged += values.length; assert.ok(values.every(v=>v.status==="pending" && v.source.submissionId===id));
    assert.equal(options.session,session);
  });
  assert.equal(await submitArtistInvitationTransaction(hash,input,session,now),3);
  assert.equal(staged,3);
  t.mock.method(Invite as any,"updateOne",async()=>({matchedCount:0}));
  await assert.rejects(()=>submitArtistInvitationTransaction(hash,input,session,now),/no longer open/);
  assert.equal(staged,3);
  t.mock.method(Invite as any,"findOne",()=>({session:()=>({lean:async()=>null})}));
  await assert.rejects(()=>submitArtistInvitationTransaction(hash,input,session,now),/unavailable/);
});
