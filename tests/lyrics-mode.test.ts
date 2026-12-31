import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLyricsMode, LYRIC_LANGUAGES, LYRIC_MODES } from "@/app/components/sync-lyrics/lyrics-mode";
import { selectLyricsText } from "@/app/components/sync-lyrics/lyrics-parser";

test("canonical and malformed lyric options resolve safely while preserving legacy English links", () => {
  for (const mode of LYRIC_MODES) assert.equal(normalizeLyricsMode(mode), mode);
  assert.equal(normalizeLyricsMode("english"), "meaning");
  for (const value of [undefined, null, "", "invalid", ["meaning", "romanized"]]) {
    assert.equal(normalizeLyricsMode(value), "burmese");
  }
  assert.deepEqual(LYRIC_LANGUAGES, {romanized: "my-Latn", burmese: "my", meaning: "en"});
  assert.equal(selectLyricsText({burmese: "A", romanized: "B", meaning: "C"}, "english"), "C");
});
