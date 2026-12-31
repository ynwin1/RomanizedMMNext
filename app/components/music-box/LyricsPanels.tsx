import { memo, type CSSProperties, type ReactNode } from "react";
import { LYRIC_LANGUAGES, LYRIC_MODES, type LyricsMode } from "../sync-lyrics/lyrics-mode";
import { parseLyricsWithTimestamps } from "../sync-lyrics/lyrics-parser";

type LyricsPanelsProps = {
  lyrics: Record<LyricsMode, string>;
  selectedOption: LyricsMode;
  headings: Record<LyricsMode, string>;
  unavailable: string;
  renderActive: (lyrics: string) => ReactNode;
  style: CSSProperties;
};

// Inactive panels are real user-selectable content, not duplicate SEO text.
// They are non-interactive and memoized so playback updates don't reparse them.
const StaticLyrics = memo(function StaticLyrics({text}: {text: string}) {
  return <div className="w-full">
    {parseLyricsWithTimestamps(text).map((line, index) =>
      <div key={index} className="block w-full whitespace-pre-wrap break-words py-1">{line.text || "\u00a0"}</div>
    )}
  </div>;
});

export default function LyricsPanels({lyrics, selectedOption, headings, unavailable, renderActive, style}: LyricsPanelsProps) {
  return <>
    {LYRIC_MODES.map(mode => {
      const active = mode === selectedOption;
      const text = lyrics[mode];
      return <div key={mode} id={`lyrics-panel-${mode}`} role="region"
        aria-labelledby={`lyrics-heading-${mode}`} hidden={!active} className="space-y-5">
        <h2 id={`lyrics-heading-${mode}`} className="text-center text-2xl font-semibold tracking-tight text-foreground">{headings[mode]}</h2>
        <div lang={text.trim() ? LYRIC_LANGUAGES[mode] : undefined}
          className="min-w-0 whitespace-pre-wrap break-words border border-theme-border bg-surface px-4 py-6 text-left text-foreground sm:px-8 sm:py-8 sm:text-center"
          style={style}>
          {!text.trim() ? <p className="text-sm text-muted">{unavailable}</p>
            : active ? renderActive(text) : <StaticLyrics text={text}/>}
        </div>
      </div>;
    })}
  </>;
}
