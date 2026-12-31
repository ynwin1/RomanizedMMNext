import { createSign } from "node:crypto";
import { z } from "zod";
import { searchConsoleRanges, type SearchConsoleReport, type SearchRange, type SearchPeriod, type SearchMetrics } from "../application/search-console-report";

const SITE = "sc-domain:romanizedmm.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEARCH_URL = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE)}/searchAnalytics/query`;
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const PAGE_LIMIT = 2500;
const credentialsSchema = z.object({ client_email: z.string().email(), private_key: z.string().min(1) });
type Credentials = z.infer<typeof credentialsSchema>;
const metricSchema = z.object({
  clicks: z.number().finite().nonnegative(),
  impressions: z.number().finite().nonnegative(),
  ctr: z.number().finite().min(0).max(1),
  position: z.number().finite().nonnegative(),
});
const rowSchema = metricSchema.extend({keys: z.array(z.string()).optional()});
const responseSchema = z.object({rows: z.array(rowSchema).optional()});
const tokenSchema = z.object({access_token: z.string().min(1)});

class SearchConsoleError extends Error {
  constructor(readonly kind: "permission_denied" | "unavailable") {
    super(kind);
  }
}

function encoded(value: object) { return Buffer.from(JSON.stringify(value)).toString("base64url"); }

export function createSearchConsoleAssertion(credentials: Credentials, now: Date): string {
  const iat = Math.floor(now.getTime()/1000);
  const message = encoded({alg:"RS256",typ:"JWT"}) + "." + encoded({
    iss:credentials.client_email, scope:SCOPE, aud:TOKEN_URL, iat, exp:iat+3600,
  });
  const signature = createSign("RSA-SHA256").update(message).sign(credentials.private_key).toString("base64url");
  return message + "." + signature;
}

async function post(fetcher: typeof fetch, url: string, headers: Record<string,string>, body: string) {
  const response = await fetcher(url, {method:"POST",headers,body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new SearchConsoleError(response.status === 403 || response.status === 401 ? "permission_denied" : "unavailable");
  return response.json() as Promise<unknown>;
}

async function query(fetcher: typeof fetch, token: string, range: SearchRange, byPage: boolean) {
  const response = await post(fetcher, SEARCH_URL, {
    "Content-Type":"application/json",Authorization:`Bearer ${token}`,
  }, JSON.stringify({...range, type:"web", dataState:"final", dimensions:byPage?["page"]:[], rowLimit:byPage?PAGE_LIMIT:1}));
  const parsed = responseSchema.safeParse(response);
  if (!parsed.success) throw new SearchConsoleError("unavailable");
  return parsed.data.rows ?? [];
}

function metrics(row: SearchMetrics): SearchMetrics {
  return {clicks:row.clicks, impressions:row.impressions, ctr:row.ctr, position:row.position};
}

async function period(fetcher: typeof fetch, token: string, range: SearchRange): Promise<SearchPeriod> {
  const [totals, rows] = await Promise.all([query(fetcher,token,range,false),query(fetcher,token,range,true)]);
  return {
    range, totals:totals[0] ? metrics(totals[0]) : null,
    pages:rows.flatMap(row => row.keys?.length === 1 ? [{...metrics(row),url:row.keys[0]}] : []),
    rowLimitReached:rows.length >= PAGE_LIMIT,
  };
}

/** Server-only credentials, fixed Google endpoints, readonly scope, four bounded queries per admin visit. */
export async function getSearchConsoleReport(
  raw: string | undefined = process.env.GSC_SERVICE_ACCOUNT_JSON,
  fetcher: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<SearchConsoleReport> {
  if (!raw?.trim()) return {status:"not_configured"};
  let assertion: string;
  try {
    assertion = createSearchConsoleAssertion(credentialsSchema.parse(JSON.parse(raw)),now);
  } catch {
    return {status:"invalid_configuration"};
  }
  try {
    const response = await post(fetcher,TOKEN_URL,{"Content-Type":"application/x-www-form-urlencoded"},
      new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion}).toString());
    const token = tokenSchema.safeParse(response);
    if (!token.success) return {status:"unavailable"};
    const ranges = searchConsoleRanges(now);
    const [current,previous] = await Promise.all([
      period(fetcher,token.data.access_token,ranges.current), period(fetcher,token.data.access_token,ranges.previous),
    ]);
    return {status:"ready",current,previous};
  } catch (error) {
    // Do not log upstream response bodies, tokens, or service account key material.
    return {status:error instanceof SearchConsoleError ? error.kind : "unavailable"};
  }
}
