import test from "node:test";
import assert from "node:assert/strict";
import { catalogueSeo } from "@/app/lib/catalogue-seo";
import { parseCatalogueParams } from "@/app/lib/catalogue-params";
import { filteredPublicPageSeo } from "@/app/lib/public-page-seo";
import { songPath, localizedAlternates } from "@/app/lib/seo-urls";

test("default page, tracking, and explicit default parameters consolidate to the same bilingual canonical", () => {
  for (const kind of ["songs", "artists"] as const) for (const locale of ["en", "my"]) {
    const a = catalogueSeo(kind, locale, {});
    const b = catalogueSeo(kind, locale, {page:"1", limit:"10", q:"  "});
    assert.deepEqual(a,b);
    assert.ok("alternates" in a);
    assert.equal(a.alternates?.canonical, "https://www.romanizedmm.com/" + locale + (kind === "songs" ? "/song-catalogue" : "/artist-catalogue"));
    assert.ok(a.alternates && "languages" in a.alternates);
  }
});

test("real default-size catalogue pages self-canonicalize without cross-locale slice hreflang", () => {
  const result = catalogueSeo("songs", "en", {page:"2", limit:"10"}, 5);
  assert.ok("alternates" in result);
  assert.deepEqual(result.alternates, {canonical:"https://www.romanizedmm.com/en/song-catalogue?page=2"});
  assert.match(String(result.title), /Page 2/);
  assert.equal(result.openGraph.url, "https://www.romanizedmm.com/en/song-catalogue?page=2");
});

test("search, alternate page sizes, filtered discovery and out-of-range slices stay crawlable but noindex", () => {
  for (const result of [
    catalogueSeo("songs", "en", {q:"song"}),
    catalogueSeo("artists", "my", {limit:"40",page:"2"}),
    catalogueSeo("songs", "en", {page:"12"},3),
    filteredPublicPageSeo("moods","en",true),
    filteredPublicPageSeo("playlists","my",true),
  ]) {
    assert.ok("robots" in result);
    assert.deepEqual(result.robots, {index:false, follow:true});
    assert.equal("alternates" in result, false);
  }
});

test("catalogue parser safely handles malformed and repeated params with shared limits", () => {
  assert.deepEqual(parseCatalogueParams("songs",{page:["2","3"], limit:"200", q:[" song ","other"]}),{page:2,limit:100,q:"song"});
  assert.deepEqual(parseCatalogueParams("artists",{page:"Infinity",limit:"15"}),{page:1,limit:10,q:""});
  assert.deepEqual(parseCatalogueParams("songs",{page:"9999999999",limit:"2.5"}),{page:1,limit:2,q:""});
});

test("canonical song paths use the existing title slug and encode reserved characters", () => {
  const path = songPath("A # B? (မြန်မာ)",17);
  assert.equal(path, "/song/A%23B%3F/17");
  assert.deepEqual(localizedAlternates(path,"my"),{canonical:"https://www.romanizedmm.com/my/song/A%23B%3F/17",languages:{en:"https://www.romanizedmm.com/en/song/A%23B%3F/17",my:"https://www.romanizedmm.com/my/song/A%23B%3F/17"}});
});

test("artist sort and coverage/type filters are crawlable but not separately indexed", () => {
  for (const params of [{sort:"songs"}, {coverage:"with-songs"}, {coverage:"without-songs"}, {type:"Band"}]) {
    const meta = catalogueSeo("artists", "en", params);
    assert.ok("robots" in meta);
    assert.deepEqual(meta.robots, {index:false, follow:true});
    assert.equal("alternates" in meta, false);
  }
  assert.deepEqual(catalogueSeo("artists", "en", {sort:"name", coverage:"all", type:""}), catalogueSeo("artists", "en", {}));
});
