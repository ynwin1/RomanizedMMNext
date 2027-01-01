import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { getSearchConsoleReport, searchOpportunities, type OpportunityPage, type SearchConsoleReport } from "@/modules/analytics";
import { songService } from "@/modules/songs";
import { songPath, localizedUrl } from "@/app/lib/seo-urls";

const statusCopy: Record<Exclude<SearchConsoleReport["status"],"ready">, string> = {
  not_configured:"Search Console is not configured for this deployment.",
  invalid_configuration:"The server's service account configuration is invalid.",
  permission_denied:"Google denied access. Check the Search Console property permissions and API access.",
  unavailable:"Search Console could not return a complete report. Try again later.",
};

const number = (value: number) => value.toLocaleString("en-US");
const pct = (value: number) => (value*100).toFixed(1)+"%";
function delta(current: number, previous?: number) {
  if (previous === undefined || previous === 0) return "No comparable baseline";
  const change = (current-previous)/previous;
  return (change>0?"+":"")+pct(change)+" vs previous period";
}

function OpportunityTable({title,description,rows}: {
  title:string;description:string;rows:readonly (OpportunityPage & {previousClicks?:number;lostClicks?:number})[];
}) {
  return <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
    <h2 className="text-xl font-semibold">{title} <span className="text-sm font-normal text-zinc-400">({rows.length})</span></h2>
    <p className="mt-2 text-sm text-zinc-400">{description}</p>
    {rows.length ? <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-zinc-700 text-zinc-400"><tr>
          <th className="p-2">Page</th><th className="p-2">Clicks</th><th className="p-2">Impressions</th>
          <th className="p-2">CTR</th><th className="p-2">Position</th><th className="p-2">Action</th>
        </tr></thead>
        <tbody className="divide-y divide-zinc-800">{rows.slice(0,10).map(row => <tr key={row.url}>
          <td className="p-2 max-w-xs break-words">
            <a href={row.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-indigo-300">{row.label}</a>
            <p className="mt-1 text-xs text-zinc-500">{new URL(row.url).pathname.split("/")[1].toUpperCase()}</p>
          </td>
          <td className="p-2 tabular-nums">{number(row.clicks)}
            {row.lostClicks !== undefined && <p className="text-xs text-red-300">−{number(row.lostClicks)} vs {number(row.previousClicks!)}</p>}
          </td>
          <td className="p-2 tabular-nums">{number(row.impressions)}</td>
          <td className="p-2 tabular-nums">{pct(row.ctr)}</td>
          <td className="p-2 tabular-nums">{row.position.toFixed(1)}</td>
          <td className="p-2"><Link href={row.editHref} className="text-indigo-300 underline underline-offset-4">Review</Link></td>
        </tr>)}</tbody>
      </table>
      {rows.length>10 && <p className="mt-3 text-xs text-zinc-400">Showing the 10 highest-priority candidates.</p>}
    </div> : <p className="mt-4 text-sm text-zinc-400">No matching candidates in the returned data.</p>}
  </section>;
}

export default async function SeoInsightsPage() {
  // The read itself is protected; do not rely solely on the parent layout.
  await requireAdmin();
  const report = await getSearchConsoleReport();
  const recent = report.status === "ready" ? await songService.getLatestSongs(100).catch(() => null) : null;
  const opportunities = report.status === "ready" ? searchOpportunities(report.current,report.previous,recent??[]) : null;
  return <section aria-labelledby="seo-heading" className="space-y-6">
    <header className="flex flex-wrap justify-between gap-4">
      <div><h1 id="seo-heading" className="text-3xl font-bold">SEO Insights</h1>
        <p className="mt-2 text-zinc-400">Search performance and actionable content reviews for RomanizedMM.</p></div>
      <div className="flex flex-wrap items-center gap-3">
        <a className="rounded border border-zinc-700 px-4 py-2 hover:border-indigo-400" href="https://search.google.com/search-console?resource_id=sc-domain%3Aromanizedmm.com" target="_blank" rel="noopener noreferrer">Search Console</a>
        <a className="rounded border border-zinc-700 px-4 py-2 hover:border-indigo-400" href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer">Google Analytics</a>
      </div>
    </header>
    {report.status !== "ready" ? <div role="status" className="rounded-xl border border-amber-800 bg-amber-950/20 p-5">
      <h2 className="font-semibold text-amber-200">{statusCopy[report.status]}</h2>
      <p className="mt-2 text-sm text-zinc-300">Enable the Google Search Console API for a Google Cloud service account, grant it read access to <code>sc-domain:romanizedmm.com</code>, and save its JSON key as the server-only Render environment variable <code>GSC_SERVICE_ACCOUNT_JSON</code>. Redeploy, then reload this page. Never paste the key into a public form or commit it.</p>
    </div> : <>
      <div className="text-sm text-zinc-400">Google web search · {report.current.range.startDate} to {report.current.range.endDate} (Pacific dates) · previous: {report.previous.range.startDate} to {report.previous.range.endDate}. Final data only; recent days are excluded.</div>
      {report.current.totals ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label:"Clicks", value:number(report.current.totals.clicks), note:delta(report.current.totals.clicks,report.previous.totals?.clicks) },
          { label:"Impressions", value:number(report.current.totals.impressions), note:delta(report.current.totals.impressions,report.previous.totals?.impressions) },
          { label:"CTR", value:pct(report.current.totals.ctr), note:report.previous.totals?`Previous ${pct(report.previous.totals.ctr)}`:"No comparable baseline" },
          { label:"Average position", value:report.current.totals.position.toFixed(1), note:report.previous.totals?`Previous ${report.previous.totals.position.toFixed(1)}`:"No comparable baseline" },
        ].map(card => <div key={card.label} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <p className="text-sm text-zinc-400">{card.label}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{card.value}</p>
          <p className="mt-2 text-xs text-zinc-400">{card.note}</p>
        </div>)}
      </div> : <p role="status" className="rounded border border-zinc-700 p-4 text-sm text-zinc-400">Google returned no property totals for this period. This is not a zero-traffic measurement.</p>}
      <p className="text-xs text-zinc-400">Property totals are queried separately. Page results contain up to 2,500 top rows per period and may omit low-traffic pages; candidates are heuristics, not ranking guarantees.
        {(report.current.rowLimitReached || report.previous.rowLimitReached) && " The page result limit was reached; the lists are incomplete."}</p>
      {opportunities && <>
        <OpportunityTable title="Traffic declines" description="Pages with at least 20 previous clicks, 10 fewer clicks and a decline of at least 30% across the two 28-day periods. Review before changing content." rows={opportunities.declines}/>
        <OpportunityTable title="High-impression, low CTR songs" description="At least 100 impressions, average position 1–20 and CTR below 3%. Review the title, description and search intent." rows={opportunities.lowCtr}/>
        <OpportunityTable title="Near the top three" description="Song pages with at least 100 impressions and average position above 3 and up to 10. Review relevance and internal links." rows={opportunities.nearTop}/>
        <OpportunityTable title="Artist profiles to review" description="At least 100 impressions, position 1–20 and CTR below 3%. Review biography and linked songs." rows={opportunities.artists}/>
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <h2 className="text-xl font-semibold">Recent songs with no returned visibility</h2>
          <p className="mt-2 text-sm text-zinc-400">Up to 100 latest songs added within the current period, allowing at least seven days before the period end. Neither locale had an impression row in the returned page data. This is not proof of non-indexation; inspect the URL in Search Console.</p>
          {recent === null || report.current.rowLimitReached || !report.current.totals ? <p className="mt-4 text-sm text-zinc-400">Not available with the current data coverage.</p> :
            opportunities.newWithoutVisibility.length ? <ul className="mt-4 divide-y divide-zinc-800">{opportunities.newWithoutVisibility.slice(0,15).map(song => <li key={song.mmid} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
              <a href={localizedUrl("en",songPath(song.songName,song.mmid))} target="_blank" rel="noopener noreferrer" className="underline">{song.songName}</a>
              <Link href={`/admin/songs/${song.mmid}/edit`} className="text-indigo-300 underline">Review</Link>
            </li>)}</ul> : <p className="mt-4 text-sm text-zinc-400">No matching recent songs in the returned data.</p>}
          {opportunities.newWithoutVisibility.length>15 && <p className="mt-2 text-xs text-zinc-400">Showing 15 of {opportunities.newWithoutVisibility.length} candidates.</p>}
        </section>
      </>}
    </>}
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <h2 className="text-xl font-semibold">Core Web Vitals</h2>
      <p className="mt-2 text-sm text-zinc-300">Public-page real-user performance is sent to the existing GA4 property as <code>web_vital</code> events. Use an Exploration with metric name, rating, page template and locale. These are document-load measurements, not per-client-navigation scores.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {[["LCP","≤ 2.5 s"],["INP","≤ 200 ms"],["CLS","≤ 0.1"]].map(([metric,target])=><div key={metric} className="rounded border border-zinc-700 p-3"><p className="text-sm text-zinc-400">{metric} good threshold (p75)</p><p className="mt-1 font-semibold">{target}</p></div>)}
      </div>
      <p className="mt-3 text-sm text-zinc-400">These thresholds are targets, not measured results. Use the Core Web Vitals report in Search Console for Chrome field-data p75 and reassess after a complete rolling 28-day window. GA4 custom definitions are required for the new event parameters.</p>
    </section>
  </section>;
}
