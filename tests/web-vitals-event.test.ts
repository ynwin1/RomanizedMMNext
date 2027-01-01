import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {webVitalsEvent} from "@/app/components/google-analytics/web-vitals-event";

test("web vitals report rounded milliseconds and scaled CLS, with only coarse route labels", () => {
  assert.deepEqual(webVitalsEvent({name:"LCP",value:2499.3,rating:"good"},"/my/song/PrivateSlug/123"),{
    metric_name:"LCP",metric_value:2499,metric_unit:"ms",metric_rating:"good",
    page_template:"song",page_locale:"my",non_interaction:true,
  });
  const cls=webVitalsEvent({name:"CLS",value:0.1234,rating:"needs-improvement"},"/en/artist/example");
  assert.equal(cls?.metric_value,123);
  assert.equal(cls?.metric_unit,"cls_x1000");
  assert.equal(cls?.page_template,"artist");
  assert.equal(webVitalsEvent({name:"INP",value:200,rating:"good"},"/en")?.page_template,"home");
});

test("invalid metrics, private paths and retired FID do not emit events", () => {
  for(const path of ["/admin","/api/song/1","/en/private","/my/song/A/1/edit"]) {
    assert.equal(webVitalsEvent({name:"LCP",value:100,rating:"good"},path),null);
  }
  for(const metric of [{name:"FID",value:10,rating:"good"},{name:"INP",value:Infinity,rating:"poor"},{name:"CLS",value:-1,rating:"good"},{name:"LCP",value:100,rating:"unknown"}]) {
    assert.equal(webVitalsEvent(metric,"/en"),null);
  }
});

test("public analytics installs the observer without putting it on admin pages", () => {
  const analytics=readFileSync("app/components/google-analytics/GoogleAnalytics.tsx","utf8");
  const observer=readFileSync("app/components/google-analytics/WebVitals.tsx","utf8");
  const admin=readFileSync("app/admin/layout.tsx","utf8");
  assert.match(analytics,/<WebVitals \/>/);
  assert.match(observer,/useReportWebVitals\(report\)/);
  assert.match(observer,/analytics\("event","web_vital",event\)/);
  assert.doesNotMatch(admin,/GoogleAnalytics|WebVitals/);
});

test("SEO dashboard independently authorizes before calling Google or reading songs", () => {
  const source=readFileSync("app/admin/seo/page.tsx","utf8");
  assert.ok(source.indexOf("await requireAdmin()") < source.indexOf("await getSearchConsoleReport()"));
  assert.match(source,/report.status === "ready" \? await songService.getLatestSongs\(100\)/);
  assert.match(source,/not proof of non-indexation/);
});
