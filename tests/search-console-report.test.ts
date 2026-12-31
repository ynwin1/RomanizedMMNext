import test from "node:test";
import assert from "node:assert/strict";
import {searchConsoleRanges, searchOpportunities, type SearchPeriod, type SearchPage} from "@/modules/analytics/application/search-console-report";

const page = (path: string, values: Partial<SearchPage> = {}): SearchPage => ({
  url:"https://www.romanizedmm.com"+path,clicks:20,impressions:1000,ctr:0.02,position:5,...values,
});
const period = (pages: SearchPage[], rowLimitReached=false): SearchPeriod => ({
  range:{startDate:"2026-12-01",endDate:"2026-12-28"},totals:{clicks:1000,impressions:10000,ctr:0.1,position:5},pages,rowLimitReached,
});

test("Search Console comparison uses two equal non-overlapping Pacific windows and excludes recent dates", () => {
  // Jan 1 UTC is still Dec 31 in Pacific Time.
  assert.deepEqual(searchConsoleRanges(new Date("2027-01-01T02:00:00Z")),{
    current:{startDate:"2026-12-01",endDate:"2026-12-28"},
    previous:{startDate:"2026-11-03",endDate:"2026-11-30"},
  });
});

test("opportunities rank by impressions and lost clicks without treating absent rows as zero", () => {
  const a=page("/en/song/A/1"),b=page("/my/song/B/2",{impressions:2000,ctr:0.01,position:4});
  const artist=page("/en/artist/a",{impressions:200,ctr:0.01});
  const foreign=page("/en/song/Fake/8",{url:"https://other.test/en/song/Fake/8"});
  const current=period([a,b,artist,foreign,page("/en/song/Small/5",{impressions:99})]);
  const previous=period([{...a,clicks:60},{...b,clicks:100},page("/en/song/Missing/9",{clicks:100})]);
  const result=searchOpportunities(current,previous,[]);
  assert.deepEqual(result.lowCtr.map(p=>p.mmid),[2,1]);
  assert.deepEqual(result.nearTop.map(p=>p.mmid),[2,1]);
  assert.deepEqual(result.declines.map(p=>[p.mmid,p.lostClicks]),[[2,80],[1,40]]);
  assert.deepEqual(result.artists.map(p=>p.editHref),["/admin/artists/a/edit"]);
  assert.equal(result.lowCtr[0].editHref,"/admin/songs/2/edit");
});

test("visibility review respects both locales, minimum observation age, and incomplete coverage", () => {
  const recent = [
    {mmid:1,songName:"Already visible",createdAt:new Date("2026-12-05")},
    {mmid:2,songName:"No returned row",createdAt:new Date("2026-12-06")},
    {mmid:3,songName:"Too recent",createdAt:new Date("2026-12-25")},
    {mmid:4,songName:"Old",createdAt:new Date("2026-11-20")},
    {mmid:5,songName:"Unknown age"},
  ];
  const current=period([page("/my/song/OldSlug/1")]);
  assert.deepEqual(searchOpportunities(current,period([]),recent).newWithoutVisibility.map(s=>s.mmid),[2]);
  assert.deepEqual(searchOpportunities({...current,rowLimitReached:true},period([]),recent).newWithoutVisibility,[]);
  assert.deepEqual(searchOpportunities({...current,totals:null},period([]),recent).newWithoutVisibility,[]);
});
