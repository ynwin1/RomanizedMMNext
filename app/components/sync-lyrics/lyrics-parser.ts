import { normalizeLyricsMode } from "./lyrics-mode";

export interface ParsedLyric {
  text: string;
  startTime: number;
}

export function selectLyricsText(
  lyrics: { romanized: string; burmese: string; meaning: string },
  selectedOption: string,
): string {
  return lyrics[normalizeLyricsMode(selectedOption)];
}

/** Pure parsing, safe to execute on the server before hydration. */
export function parseLyricsWithTimestamps(value: string): ParsedLyric[] {
  return value.split("\n").map(line => {
    const match = line.match(/^\[(\d+):(\d+)\](.*)/);
    if (!match) return { text: line.trim(), startTime: -1 };
    return {
      text: match[3].trim(),
      startTime: Number(match[1]) * 60 + Number(match[2]),
    };
  });
}

/** Latest started legacy lyric, or no highlight before the first timestamp. */
export function activeLegacyLyricIndex(lyrics: readonly ParsedLyric[], seconds: number): number {
  for (let i = lyrics.length - 1; i >= 0; i--) {
    if (lyrics[i].startTime >= 0 && lyrics[i].startTime <= seconds) return i;
  }
  return -1;
}
