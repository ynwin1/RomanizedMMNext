import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { artistService, ArtistSlugSchema } from "@/modules/artists";
import { NotFoundError } from "@/shared/errors/not-found.error";
import ArtistSuggestionForm from "./suggestion-form";

export const metadata: Metadata = { title: "Suggest an artist update", robots: { index: false, follow: false } };

export default async function ArtistSuggestionPage({ params }: { params: Promise<{ slug: string; locale: string }> }) {
  const { slug,locale } = await params;
  const parsed = ArtistSlugSchema.safeParse(slug);
  if (!parsed.success) notFound();
  const artist = await artistService.getCanonicalProfile(parsed.data).catch(error => { if (error instanceof NotFoundError) notFound(); throw error; });
  const path = `/${locale}/artist/${encodeURIComponent(artist.slug)}`;
  if (artist.slug !== slug) permanentRedirect(path + "/suggest");
  const my = locale === "my";
  return <section className="mx-auto max-w-xl px-4 py-10 text-foreground">
    <Link href={path} className="text-sm text-accent underline">{my?"အဆိုတော်စာမျက်နှာသို့":"Back to artist"}</Link>
    <h1 className="mt-5 text-3xl font-bold">{my?`${artist.name} အတွက် အကြံပြုချက်`:`Suggest an update for ${artist.name}`}</h1>
    <p className="mb-7 mt-3 text-muted">{my?"ယုံကြည်စိတ်ချရသော လူသိရှင်ကြား ရင်းမြစ်လင့်ခ်တစ်ခုနှင့် အချက်အလက်တစ်ခု ပေးပို့ပါ။ စစ်ဆေးပြီးမှ ထုတ်ပြန်ပါမည်။":"Help improve this profile with one factual correction or addition and a public source. We review every suggestion before publication."}</p>
    <ArtistSuggestionForm slug={artist.slug} locale={locale} />
  </section>;
}
