"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { lookupInvitationAction, submitInvitationAction } from "./actions";

const input = "mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-950";
function ResponseForm({ name, token }: { name: string; token: string }) {
  const [state, action, pending] = useActionState(submitInvitationAction.bind(null,token), {});
  const [values, setValues] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const field = (key: string) => ({ name: key, value: values[key] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues(previous => ({ ...previous, [key]: event.target.value })) });
  const check = (key: string) => ({ name: key, checked: checks[key] ?? false, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setChecks(previous => ({ ...previous, [key]: event.target.checked })) });
  if (state.ok) return <section><h1 className="text-3xl font-semibold">Thank you, {name}.</h1><p className="mt-4">{state.message}</p></section>;
  const lists = [["aliases","Other artist names"],["musicGenre","Genres"],["origin","Where you are from"],["labels","Record labels"],["members","Band members"]];
  const links = [["facebook","Facebook"],["instagram","Instagram"],["youtube","YouTube"],["spotify","Spotify"],["appleMusic","Apple Music"],["imageLink","Authorized artist photo URL"],["bannerLink","Authorized banner URL"]];
  return <section>
    <h1 className="text-3xl font-semibold">Tell us about {name}</h1>
    <p className="mt-3 text-zinc-600">Help us introduce your music to listeners. All details are optional; share at least one and only information you're comfortable making public. Burmese or English is welcome.</p>
    <form action={action} className="mt-8 space-y-7">
      <section className="space-y-4"><h2 className="text-xl font-semibold">About the artist</h2>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">Burmese name<input {...field("nameMy")} maxLength={500} className={input} /></label>
        <label className="text-sm">Artist type (solo, band, etc.)<input {...field("type")} maxLength={500} className={input} /></label>
        {lists.map(([key,label]) => <label key={key} className="text-sm">{label} (one per line)<textarea {...field(key)} rows={3} maxLength={4000} className={input} /></label>)}</div>
        <label className="block text-sm">Biography in English<textarea {...field("biography")} rows={5} maxLength={12000} className={input} /></label>
        <label className="block text-sm">Biography in Burmese<textarea {...field("biographyMy")} rows={5} maxLength={12000} className={input} /></label>
        <label className="block text-sm">Other public fact you would like to share<textarea {...field("unknownFact")} rows={3} maxLength={4000} className={input} /></label>
      </section>
      <section className="space-y-4 border-t border-zinc-200 pt-5"><h2 className="text-xl font-semibold">Official links and photos</h2>
        <div className="grid gap-4 sm:grid-cols-2">{links.map(([key,label]) => <label key={key} className="text-sm">{label}<input {...field(key)} type="url" maxLength={2048} className={input} /></label>)}</div>
      </section>
      <section className="space-y-4 border-t border-zinc-200 pt-5"><h2 className="text-xl font-semibold">Review and permission</h2>
        <label className="block text-sm">Supporting public link<input {...field("sourceUrl")} type="url" maxLength={2048} className={input} /></label>
        <label className="block text-sm">Private note for RomanizedMM (please don't include personal contact details)<textarea {...field("notes")} rows={3} maxLength={2000} className={input} /></label>
        <label className="flex items-start gap-3 text-sm"><input className="mt-1" {...check("authorized")} type="checkbox" required />I am the artist or an authorized representative, and I have permission to supply these details and images.</label>
        <label className="flex items-start gap-3 text-sm"><input className="mt-1" {...check("consent")} type="checkbox" required />I agree that the public information supplied may be published on RomanizedMM after editorial review. My private note will not be published.</label>
      </section>
      {state.message && <p role="status" className="text-sm">{state.message}</p>}
      <button disabled={pending} className="w-full rounded-md bg-zinc-950 px-4 py-3 font-medium text-white disabled:opacity-50">{pending ? "Submitting…" : "Submit artist information"}</button>
    </form>
  </section>;
}
export default function IntakeForm() {
  const savedToken = useRef<string | undefined>(undefined);
  const [result, setResult] = useState<{ token: string; name: string } | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    const token = savedToken.current ?? window.location.hash.slice(1);
    savedToken.current = token;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) { setResult(null); return; }
    // Keep the secret in memory only. It is never passed to analytics or stored.
    window.history.replaceState(null, "", window.location.pathname);
    lookupInvitationAction(token).then(info => { if (active) setResult(info ? { token, name: info.artistName } : null); }).catch(() => { if (active) setResult(null); });
    return () => { active = false; };
  }, []);
  if (result === undefined) return <p role="status">Checking your invitation…</p>;
  if (!result) return <section><h1 className="text-3xl font-semibold">Invitation unavailable</h1><p className="mt-4 text-zinc-600">Open the original private link or ask RomanizedMM for a new invitation. Invitations expire and can be used only once.</p></section>;
  return <ResponseForm name={result.name} token={result.token} />;
}
