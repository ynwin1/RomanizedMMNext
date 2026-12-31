export const LYRIC_MODES = ["romanized", "burmese", "meaning"] as const;
export type LyricsMode = typeof LYRIC_MODES[number];

export const LYRIC_LANGUAGES: Record<LyricsMode, string> = {
  romanized: "my-Latn",
  burmese: "my",
  meaning: "en",
};

/** Keep existing deep links, including the former English alias. */
export function normalizeLyricsMode(value: unknown): LyricsMode {
  if (value === "english" || value === "meaning") return "meaning";
  if (value === "romanized") return "romanized";
  return "burmese";
}

/** Update only the display preference; never request new server data for a tab switch. */
export function lyricsModeUrl(pathname: string, search: string, hash: string, selectedOption: LyricsMode): string | null {
  const params = new URLSearchParams(search);
  const current = params.get("option");
  const nextOption = selectedOption === "burmese" ? null : selectedOption;
  if (current === nextOption && params.getAll("option").length <= 1) return null;
  if (nextOption === null) params.delete("option");
  else params.set("option", nextOption);
  const query = params.toString();
  return (query ? `${pathname}?${query}` : pathname) + hash;
}
