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
