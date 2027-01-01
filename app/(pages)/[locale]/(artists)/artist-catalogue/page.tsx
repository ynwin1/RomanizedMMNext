import { catalogueSeo } from "@/app/lib/catalogue-seo";
import { isIndexableArtistCatalogueView, parseArtistCatalogueOptions, type CatalogueParams } from "@/app/lib/catalogue-params";
import React from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Metadata } from "next";
import ArtistCard from "@/app/components/catalogue/ArtistCard";
import Pagination from "@/app/components/catalogue/Pagination";
import ItemsPerPageSelector from "@/app/components/items-selector/ItemsSelector";
import CatalogueSearch from "@/app/components/catalogue/CatalogueSearch";
import { getCatalogue } from "./artist-catalogue.data";

export type ArtistCataloguePageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<CatalogueParams>;
};

export async function generateMetadata({ params, searchParams }: ArtistCataloguePageProps): Promise<Metadata> {
  const { locale } = await params;
  const raw = await searchParams;
  const parsed = parseArtistCatalogueOptions(raw);
  const totalPages = isIndexableArtistCatalogueView(parsed) && parsed.page > 1
    ? (await getCatalogue(parsed)).totalPages
    : undefined;
  return catalogueSeo("artists", locale, raw, totalPages);
}

const Page = async ({ params, searchParams }: ArtistCataloguePageProps) => {
  const { locale } = await params;
  const options = parseArtistCatalogueOptions(await searchParams);
  const query = options.q;
  const { artists, totalPages, matchingArtists, totalArtists, artistsWithSongs, types } = await getCatalogue(options);

  const translator = await getTranslations("ArtistCatalogue");
  const selectClass = "min-h-11 rounded-lg border border-theme-border bg-surface px-3 text-foreground";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-14 pt-10 sm:px-6">
      <header className="mb-8 border-b border-theme-border pb-8">
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{translator("title")}</h1>
        <p className="mt-3 text-sm text-muted">{totalArtists} {locale === "my" ? "အဆိုတော်များ" : "artists"} · {artistsWithSongs} {locale === "my" ? "သီချင်းရှိသူများ" : "with songs on RomanizedMM"}</p>
      </header>
      <div className="mb-6 rounded-xl border border-theme-border bg-surface p-4 sm:p-5">
        <CatalogueSearch initialQuery={query} locale={locale} mode="artists" />
        <form method="get" className="mt-4 flex flex-wrap items-end gap-3 border-t border-theme-border pt-4">
          {query && <input type="hidden" name="q" value={query} />}
          {options.limit !== 10 && <input type="hidden" name="limit" value={options.limit} />}
          <label className="flex flex-col gap-1 text-sm text-muted">
            {locale === "my" ? "အစီအစဉ်" : "Sort by"}
            <select name="sort" defaultValue={options.sort} className={selectClass}>
              <option value="name">A–Z</option><option value="songs">{locale === "my" ? "သီချင်းအများဆုံး" : "Most songs on RomanizedMM"}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            {locale === "my" ? "သီချင်းများ" : "Song coverage"}
            <select name="coverage" defaultValue={options.coverage} className={selectClass}>
              <option value="all">{locale === "my" ? "အားလုံး" : "All artists"}</option>
              <option value="with-songs">{locale === "my" ? "သီချင်းရှိသူများ" : "With songs"}</option>
              <option value="without-songs">{locale === "my" ? "သီချင်းမရှိသေးသူများ" : "No songs yet"}</option>
            </select>
          </label>
          {types.length > 0 && <label className="flex flex-col gap-1 text-sm text-muted">
            {locale === "my" ? "အမျိုးအစား" : "Artist type"}
            <select name="type" defaultValue={options.type} className={selectClass}>
              <option value="">{locale === "my" ? "အားလုံး" : "All types"}</option>
              {types.map(type => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>}
          <button className="min-h-11 rounded-lg border border-theme-border bg-surface-raised px-4 text-sm font-medium hover:border-accent">{locale === "my" ? "ရွေးရန်" : "Apply"}</button>
          {(options.sort !== "name" || options.coverage !== "all" || options.type) && <Link href={`/${locale}/artist-catalogue${query ? "?q=" + encodeURIComponent(query) : ""}`} className="self-center text-sm text-accent underline">{locale === "my" ? "အားလုံး" : "Reset filters"}</Link>}
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-theme-border pt-4">
          <p className="text-sm text-muted">
            {matchingArtists} {locale === "my" ? "အဆိုတော်များ" : matchingArtists === 1 ? "artist" : "artists"}{query ? ` · “${query}”` : ""}
          </p>
          <ItemsPerPageSelector />
        </div>
      </div>
      {artists.length ? <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {artists.map(artist => <ArtistCard key={artist.slug} locale={locale} artist={artist} />)}
      </div> : (
        <div className="rounded-xl border border-theme-border bg-surface px-6 py-14 text-center">
          <h2 className="text-xl font-semibold text-foreground">{locale === "my" ? "အဆိုတော် မတွေ့ပါ" : "No artists found"}</h2>
          <p className="mt-2 text-sm text-muted">{locale === "my" ? "အခြားအမည်ဖြင့် ရှာကြည့်ပါ။" : "Try another name or browse the full artist catalogue."}</p>
          <Link href={`/${locale}/artist-catalogue`} className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent hover:bg-accent-hover">{locale === "my" ? "အဆိုတော်အားလုံး" : "Show all artists"}</Link>
        </div>
      )}
      {totalPages > 1 && <nav aria-label="Artist catalogue pages" className="mt-10 flex justify-center">
        <Pagination totalPages={totalPages} />
      </nav>}
    </main>
  );
};

export default Page;
