import { localizedAlternates, seoLocale } from "@/app/lib/seo-urls";

const PAGES = {
  home: {
    path: "",
    en: { title: "Myanmar Song Lyrics, Romanization & Meaning", description: "Discover Myanmar songs with original Burmese lyrics, romanized pronunciation and English meanings. Find your favorite songs and artists on RomanizedMM." },
    my: { title: "မြန်မာသီချင်းစာသားနှင့် အဓိပ္ပာယ်များ", description: "မြန်မာသီချင်းစာသားများ၊ မြန်းဂလစ်ရှ် အသံထွက်နှင့် အင်္ဂလိပ်ဘာသာပြန် အဓိပ္ပာယ်များကို ရှာဖွေဖတ်ရှုနိုင်ပါသည်။" },
  },
  songs: {
    path: "/song-catalogue",
    en: { title: "Myanmar Song Lyrics Catalogue", description: "Browse and search Myanmar songs by title or artist. Explore Burmese lyrics, romanized pronunciation and English meanings." },
    my: { title: "မြန်မာသီချင်းစာသားများ", description: "နှစ်သက်ရာ မြန်မာသီချင်းများကို သီချင်းအမည် သို့မဟုတ် အဆိုတော်အမည်ဖြင့် ရှာဖွေပြီး သီချင်းစာသားနှင့် အဓိပ္ပာယ်များကို ဖတ်ရှုပါ။" },
  },
  artists: {
    path: "/artist-catalogue",
    en: { title: "Myanmar Artists & Their Songs", description: "Explore Myanmar singers and bands, discover their songs and find Burmese lyrics, romanization and English meanings." },
    my: { title: "မြန်မာအဆိုတော်များနှင့် သီချင်းများ", description: "မြန်မာအဆိုတော်များနှင့် ဂီတအဖွဲ့များကို ရှာဖွေပြီး သူတို့၏ သီချင်းများနှင့် သီချင်းစာသားများကို ဖတ်ရှုပါ။" },
  },
  about: {
    path: "/about",
    en: { title: "About RomanizedMM", description: "Learn how RomanizedMM helps listeners around the world discover Myanmar music through Burmese lyrics, romanization and English meanings." },
    my: { title: "RomanizedMM အကြောင်း", description: "မြန်မာဂီတကို ကမ္ဘာတစ်ဝန်းမှ နားဆင်သူများ သိရှိခံစားနိုင်စေရန် RomanizedMM ကို တည်ထောင်ခဲ့သည့် ရည်ရွယ်ချက်အကြောင်း ဖတ်ရှုပါ။" },
  },
  request: {
    path: "/song-request",
    en: { title: "Request Myanmar Song Lyrics", description: "Request a Myanmar song to be added to RomanizedMM and browse the current request queue and recently added songs." },
    my: { title: "သီချင်းစာသား တောင်းဆိုရန်", description: "မတွေ့သေးသော မြန်မာသီချင်းများကို တောင်းဆိုနိုင်ပြီး တောင်းဆိုထားသည့် သီချင်းများနှင့် အသစ်ထည့်ထားသော သီချင်းများကို ကြည့်ရှုပါ။" },
  },
  playlists: {
    path: "/playlists",
    en: { title: "Burmese Music Playlists", description: "Discover curated Burmese music playlists by genre. Explore Myanmar pop, rock, hip-hop, and more." },
    my: { title: "မြန်မာသီချင်း Playlist များ", description: "မြန်မာသီချင်းအမျိုးအစားအလိုက် ရွေးချယ်ထားသော Playlist များကို ရှာဖွေနားဆင်ပါ။" },
  },
  moods: {
    path: "/moods",
    en: { title: "Discover Myanmar Songs by Mood", description: "Find Myanmar songs for your mood, from romantic and nostalgic to energetic and peaceful. Explore music by how it makes you feel." },
    my: { title: "ခံစားချက်အလိုက် မြန်မာသီချင်းများ", description: "ပျော်ရွှင်မှု၊ အလွမ်း၊ အချစ် စသည့် ခံစားချက်များအလိုက် မြန်မာသီချင်းများကို ရှာဖွေပါ။" },
  },
  games: {
    path: "/game-modes",
    en: { title: "Myanmar Music Games", description: "Test your knowledge of Myanmar music with Guess the Song and Guess the Lyrics." },
    my: { title: "မြန်မာသီချင်း ဂိမ်းများ", description: "သီချင်းအမည်နှင့် သီချင်းစာသားများကို ခန့်မှန်းရသော ဂိမ်းများဖြင့် မြန်မာဂီတအကြောင်း သင်မည်မျှ သိရှိသည်ကို စမ်းသပ်ပါ။" },
  },
  guessSong: {
    path: "/game-modes/guess-the-song",
    en: { title: "Guess the Myanmar Song", description: "Test your Myanmar music knowledge by identifying songs from short clips." },
    my: { title: "မြန်မာသီချင်းအမည် ခန့်မှန်းပါ", description: "သီချင်းအပိုင်းတိုလေးများကို နားထောင်ပြီး မြန်မာသီချင်းအမည်များကို ခန့်မှန်းပါ။" },
  },
  guessLyrics: {
    path: "/game-modes/guess-the-lyrics",
    en: { title: "Guess the Myanmar Song Lyrics", description: "Test your Myanmar music knowledge by completing the missing words in song lyrics." },
    my: { title: "မြန်မာသီချင်းစာသား ခန့်မှန်းပါ", description: "မြန်မာသီချင်းများ၏ လိုနေသော စာသားများကို ဖြည့်စွက်ပြီး သင်၏ ဂီတဗဟုသုတကို စမ်းသပ်ပါ။" },
  },
} as const;

export type PublicSeoPage = keyof typeof PAGES;

/** Metadata for public pages, independent of database or AI calls. */
export function publicPageSeo(page: PublicSeoPage, locale: string) {
  const language = seoLocale(locale);
  const { title, description } = PAGES[page][language];
  const image = page === "home" ? "https://i.imgur.com/YqMt5kd.png"
    : page === "games" || page === "guessSong" || page === "guessLyrics" ? "https://i.imgur.com/epALhvr.png" : undefined;
  const alternates = localizedAlternates(PAGES[page].path, language);
  return {
    alternates,
    title: page === "about" ? { absolute: title } : title,
    description,
    openGraph: {
      title,
      description,
      type: "website" as const,
      url: alternates.canonical,
      siteName: "RomanizedMM",
      locale: language,
      alternateLocale: [language === "en" ? "my" : "en"],
      ...(image ? { images: [{ url: image, width: 800, height: 600, alt: title }] } : {}),
    },
  };
}

/** Filtered discovery views are useful to people, not a second indexable landing page. */
export function filteredPublicPageSeo(page: PublicSeoPage, locale: string, filtered: boolean) {
  const metadata = publicPageSeo(page, locale);
  if (!filtered) return metadata;
  const { alternates: _alternates, ...rest } = metadata;
  return { ...rest, robots: { index: false, follow: true } };
}
