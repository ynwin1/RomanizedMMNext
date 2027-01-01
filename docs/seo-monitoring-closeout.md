# SEO improvement closeout — P3.3

## Dashboard
Open **Admin → SEO Insights** (`/admin/seo`). The read-only report compares the latest two 28-day Pacific-date windows (three-day data lag; final Google data). Property-level totals are separately queried; page reports are limited to 2,500 top rows per period and do not establish indexing status. The dashboard highlights review candidates, not automatic changes.

The existing GSC Wizard connection is external to the deployed app. To enable live dashboard data:

1. In Google Cloud, enable the **Google Search Console API** and create a dedicated service account. No broad Google Cloud project role is required for Search Console data access.
2. In [Search Console](https://search.google.com/search-console?resource_id=sc-domain%3Aromanizedmm.com), Settings → Users and permissions, grant the service account email read access to the domain property (`sc-domain:romanizedmm.com`). Use the least privilege that provides Performance reporting.
3. Generate a JSON service account key if your organization permits it. In Render's service environment, add **GSC_SERVICE_ACCOUNT_JSON** with the complete JSON as a secret value. Never commit it or paste it into chat. Redeploy, open SEO Insights, confirm data appears. If key creation is prohibited use the organization's approved credential method rather than circumventing it.
4. Rotate/revoke the key when no longer required. The service uses only the Search Console read-only OAuth scope. No sitemap submission, indexing request, database writes, cron job, or new paid provider is introduced.

## Real-user performance
The existing GA4 tag receives `web_vital` events from the localized public layout. The observer reports document-lifecycle vitals for supported browsers, not individual soft-navigation scores. No custom identifier, raw URL, lyrics, query string, or account details is included in the custom event fields. GA4's existing automatic fields remain unchanged.

In GA4 → Admin → Custom definitions, register these event-scoped dimensions:
- `metric_name`
- `metric_rating`
- `page_template`
- `page_locale`
- `metric_unit`

Register a numerical custom metric `metric_value` (standard unit). LCP, INP, FCP and TTFB are rounded milliseconds; CLS is multiplied by 1,000 (e.g. 123 = 0.123). Do not average or sum unlike metrics. For GA4 Explorations, filter on `event_name = web_vital`, then each metric separately; use rating distribution by device category, page template and locale. Existing data before activation is not backfilled. Availability depends on consent, blockers and browser support; GA4 is not equivalent to Google's CrUX dataset.

## Post-deployment review
- Verify a cold song page shows a thumbnail, actual playback starts on click or timed lyric seek, recording switching and bottom-right floating work on mobile, and lyric format changes preserve URLs.
- Confirm anonymous song and artist HTML, robots.txt and the sitemap respond successfully; use Search Console URL Inspection on sample new songs. Do not request indexing in bulk or interpret absence from Analytics as non-indexation.
- Check the GA4 event in Realtime (events may be delayed, CLS and INP often report when leaving/hiding the page). Register the definitions before relying on Explorations.
- Configure the Chrome UX Report API key in GSC Wizard → Analytics → Core Web Vitals if desired. Search Console's Core Web Vitals report shows grouped Chrome field data. Good p75 targets: LCP ≤2.5 seconds, INP ≤200 ms, CLS ≤0.1.
- Record deployment date; review the two 28-day periods after about 4–6 weeks, using both click and impression changes, CTR, position and CrUX p75. Check device segments and high-traffic pages. Do not infer causality from traffic alone.

No traffic, live performance or ranking gain has been measured as part of this change.
