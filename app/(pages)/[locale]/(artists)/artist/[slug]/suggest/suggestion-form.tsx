"use client";
import { useActionState, useState } from "react";
import { submitArtistSuggestion } from "./actions";

const labels = [
  ["nameMy","Burmese name","မြန်မာအမည်"],["aliases","Other names","အခြားအမည်များ"],["type","Artist type","အဆိုတော်အမျိုးအစား"],
  ["musicGenre","Genres","ဂီတအမျိုးအစား"],["origin","Origin","ဇာတိ"],["labels","Record labels","တေးဂီတကုမ္ပဏီများ"],
  ["members","Band members","အဖွဲ့ဝင်များ"],["biography","Biography (English)","ကိုယ်ရေးအကျဉ်း (အင်္ဂလိပ်)"],
  ["biographyMy","Biography (Burmese)","ကိုယ်ရေးအကျဉ်း (မြန်မာ)"],["unknownFact","Other public fact","အခြားအချက်အလက်"],
  ["socials.facebook","Facebook","Facebook"],["socials.instagram","Instagram","Instagram"],["socials.youtube","YouTube","YouTube"],
  ["socials.spotify","Spotify","Spotify"],["socials.appleMusic","Apple Music","Apple Music"],
] as const;
const input = "mt-1 w-full rounded-lg border border-theme-border bg-surface px-3 py-2 text-foreground";
export default function ArtistSuggestionForm({ slug, locale }: { slug: string; locale: string }) {
  const [state,action,pending] = useActionState(submitArtistSuggestion.bind(null,slug), {});
  const [field,setField] = useState("");
  const [value,setValue] = useState("");
  const [source,setSource] = useState("");
  const [context,setContext] = useState("");
  const [confirmed,setConfirmed] = useState(false);
  const my = locale === "my";
  const msg = state.code === "received" ? (my ? "အချက်အလက်ပေးပို့မှုအတွက် ကျေးဇူးတင်ပါသည်။ စစ်ဆေးပြီးမှ ထုတ်ပြန်ပါမည်။" : "Thank you. Your suggestion has been received for editorial review.")
    : state.code === "rate-limit" ? (my ? "ခေတ္တစောင့်ပြီး ပြန်လည်ကြိုးစားပါ။" : "Submission limits have been reached. Please try again later.")
    : state.code === "failed" ? (my ? "အချက်အလက်နှင့် ရင်းမြစ်လင့်ခ်ကို စစ်ဆေးပြီး ပြန်ကြိုးစားပါ။" : "Could not submit. Check your proposed value and source URL, then try again.") : "";
  if (state.ok) return <p role="status" className="rounded-lg border border-theme-border bg-surface p-5">{msg}</p>;
  return <form action={action} className="space-y-5">
    <label className="block text-sm font-medium">{my ? "ပြင်ဆင်လိုသည့် အချက်အလက်" : "What should be updated?"}
      <select name="field" value={field} onChange={e=>setField(e.target.value)} required className={input}><option value="">{my ? "ရွေးချယ်ပါ" : "Select a field"}</option>
        {labels.map(([key,en,bm])=><option key={key} value={key}>{my?bm:en}</option>)}</select></label>
    <label className="block text-sm font-medium">{my ? "အချက်အလက်အသစ် (စာရင်းဖြစ်ပါက တစ်ကြောင်းစီရေးပါ)" : "Proposed value (one per line for lists)"}
      <textarea name="value" value={value} onChange={e=>setValue(e.target.value)} required rows={6} maxLength={6000} className={input} /></label>
    <label className="block text-sm font-medium">{my ? "လူသိရှင်ကြား ရင်းမြစ်လင့်ခ်" : "Public source URL"}
      <input name="sourceUrl" value={source} onChange={e=>setSource(e.target.value)} type="url" required maxLength={2048} className={input} /></label>
    <label className="block text-sm font-medium">{my ? "ထပ်ဆောင်းရှင်းလင်းချက် (မဖြစ်မနေမဟုတ်ပါ)" : "Context for the editor (optional; no private contact information)"}
      <textarea name="context" value={context} onChange={e=>setContext(e.target.value)} rows={3} maxLength={1000} className={input} /></label>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="confirmed" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required className="mt-1" />{my ? "လူသိရှင်ကြား ထုတ်ပြန်နိုင်သည့် အချက်အလက်ဖြစ်ကြောင်း အတည်ပြုပါသည်။" : "This is factual, publicly shareable information supported by the source."}</label>
    {msg && <p role="status" className="text-sm">{msg}</p>}
    <button disabled={pending} className="rounded-lg bg-accent px-5 py-3 font-semibold text-on-accent disabled:opacity-50">{pending ? (my?"ပေးပို့နေသည်…":"Submitting…") : (my?"အကြံပြုချက်ပေးပို့ရန်":"Submit suggestion")}</button>
  </form>;
}
