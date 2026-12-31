import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,createVerify} from "node:crypto";
import {getSearchConsoleReport,createSearchConsoleAssertion} from "@/modules/analytics/infrastructure/google-search-console";

const now=new Date("2027-01-01T02:00:00Z");
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const credentials={client_email:"service@example.test",private_key:privateKey.export({type:"pkcs8",format:"pem"}).toString()};
const raw=JSON.stringify(credentials);
const response=(value: unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
const row={clicks:7,impressions:100,ctr:0.07,position:4};

test("service account assertion is signed, readonly, short lived and fixed to Google", () => {
  const [header,payload,signature]=createSearchConsoleAssertion(credentials,now).split(".");
  assert.ok(createVerify("RSA-SHA256").update(header+"."+payload).verify(publicKey,Buffer.from(signature,"base64url")));
  const claims=JSON.parse(Buffer.from(payload,"base64url").toString());
  assert.equal(claims.scope,"https://www.googleapis.com/auth/webmasters.readonly");
  assert.equal(claims.aud,"https://oauth2.googleapis.com/token");
  assert.equal(claims.exp-claims.iat,3600);
  assert.equal(claims.iss,credentials.client_email);
});

test("missing or malformed configuration makes no provider calls", async () => {
  const unavailable:typeof fetch=async()=>{assert.fail("Unexpected network request");};
  assert.deepEqual(await getSearchConsoleReport("",unavailable,now),{status:"not_configured"});
  assert.deepEqual(await getSearchConsoleReport("{invalid",unavailable,now),{status:"invalid_configuration"});
  assert.deepEqual(await getSearchConsoleReport(JSON.stringify({...credentials,private_key:"bad"}),unavailable,now),{status:"invalid_configuration"});
});

test("queries final data with a bounded row limit and separately reads property totals", async () => {
  const calls:{url:string;init?:RequestInit}[]=[];
  const mock:typeof fetch=async(input,init)=>{
    const url=String(input);
    calls.push({url,init});
    if(url==="https://oauth2.googleapis.com/token") return response({access_token:"test-token"});
    const body=JSON.parse(String(init?.body));
    assert.equal(body.dataState,"final");
    assert.equal(body.type,"web");
    assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer test-token");
    assert.equal(init?.cache,"no-store");
    assert.equal(init?.redirect,"error");
    assert.equal(body.rowLimit,body.dimensions.length?2500:1);
    return response({rows:body.dimensions.length?[{...row,keys:["https://www.romanizedmm.com/en/song/Example/1"]}]:[{...row,clicks:70}]});
  };
  const report=await getSearchConsoleReport(raw,mock,now);
  assert.equal(report.status,"ready");
  if(report.status!=="ready") assert.fail("Expected ready report");
  assert.equal(calls.length,5);
  assert.equal(report.current.totals?.clicks,70);
  assert.equal(report.current.pages[0].clicks,7);
  assert.equal(report.previous.range.endDate,"2026-11-30");
  assert.ok(calls.slice(1).every(call=>call.url==="https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aromanizedmm.com/searchAnalytics/query"));
});

test("permission, malformed responses, and empty data are explicit states", async () => {
  const denied:typeof fetch=async()=>response({error:"private detail"},403);
  assert.deepEqual(await getSearchConsoleReport(raw,denied,now),{status:"permission_denied"});
  const malformed:typeof fetch=async(input)=>String(input).includes("oauth2")?response({access_token:"test"}):response({rows:[{clicks:"bad"}]});
  assert.deepEqual(await getSearchConsoleReport(raw,malformed,now),{status:"unavailable"});
  const empty:typeof fetch=async(input)=>String(input).includes("oauth2")?response({access_token:"test"}):response({});
  const result=await getSearchConsoleReport(raw,empty,now);
  assert.equal(result.status,"ready");
  if(result.status==="ready") assert.equal(result.current.totals,null);
});
