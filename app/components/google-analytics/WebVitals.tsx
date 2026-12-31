"use client";

import {useEffect} from "react";
import {useReportWebVitals} from "next/web-vitals";
import {webVitalsEvent,type WebVitalsEvent} from "./web-vitals-event";

type GtagWindow = Window & {gtag?: (command:"event", name:string, params:WebVitalsEvent) => void};
type ReportMetric = Parameters<Parameters<typeof useReportWebVitals>[0]>[0];
const pending: WebVitalsEvent[] = [];
const seen = new Set<string>();

function flush() {
  const analytics = (window as GtagWindow).gtag;
  if (typeof analytics !== "function") return;
  while (pending.length) {
    const event = pending.shift()!;
    try { analytics("event","web_vital",event); } catch { /* Analytics must not affect reading or playback. */ }
  }
}

function report(metric: ReportMetric) {
  if (process.env.NODE_ENV !== "production" || seen.has(metric.id)) return;
  // Web Vitals describe the document lifecycle, not a later client-side navigation.
  let path = window.location.pathname;
  try {
    const navigation = performance.getEntriesByType("navigation")[0];
    if (navigation) path = new URL(navigation.name).pathname;
  } catch { /* Fall back to the current public pathname. */ }
  const event = webVitalsEvent(metric,path);
  if (!event) return;
  if (seen.size >= 64) seen.clear();
  seen.add(metric.id);
  if (pending.length >= 32) pending.shift();
  pending.push(event);
  flush();
}

export default function WebVitals() {
  useReportWebVitals(report);
  useEffect(() => {
    window.addEventListener("romanizedmm:analytics-ready",flush);
    flush();
    return () => window.removeEventListener("romanizedmm:analytics-ready",flush);
  },[]);
  return null;
}
