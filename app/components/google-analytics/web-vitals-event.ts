import { isAnonymousSeoRoute } from "@/shared/seo-public-routes";

const metrics = ["LCP","INP","CLS","FCP","TTFB"] as const;
type Metric = typeof metrics[number];
type Rating = "good" | "needs-improvement" | "poor";

export interface WebVitalsEvent {
  metric_name: Metric;
  metric_value: number;
  metric_unit: "ms" | "cls_x1000";
  metric_rating: Rating;
  page_template: string;
  page_locale: "en" | "my" | "default";
  non_interaction: true;
}

/** Only coarse public route categories, never raw URLs, search terms, or client IDs. */
export function webVitalsEvent(metric: {name:string;value:number;rating:string}, pathname:string): WebVitalsEvent | null {
  if (!isAnonymousSeoRoute(pathname) || !metrics.includes(metric.name as Metric) ||
      !Number.isFinite(metric.value) || metric.value < 0 ||
      !["good","needs-improvement","poor"].includes(metric.rating)) return null;
  const matched = /^\/(en|my)(?:\/|$)/.exec(pathname);
  const locale = matched ? matched[1] as "en" | "my" : "default";
  const path = pathname.replace(/^\/(en|my)(?=\/|$)/,"").replace(/\/$/,"");
  const template = path.startsWith("/song/") ? "song" : path.startsWith("/artist/") ? "artist" :
    path.startsWith("/game-modes/") ? "game" : path ? path.slice(1).replaceAll("-","_") : "home";
  return {
    metric_name:metric.name as Metric, metric_value:Math.round(metric.value * (metric.name==="CLS"?1000:1)),
    metric_unit:metric.name==="CLS"?"cls_x1000":"ms", metric_rating:metric.rating as Rating,
    page_template:template,page_locale:locale,non_interaction:true,
  };
}
