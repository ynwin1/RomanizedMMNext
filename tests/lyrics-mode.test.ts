import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLyricsMode, lyricsModeUrl, LYRIC_LANGUAGES, LYRIC_MODES } from "@/app/components/sync-lyrics/lyrics-mode";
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

test("local lyric format changes retain other query parameters, hashes and locale", () => {
  const path = "/my/song/Original/203";
  assert.equal(lyricsModeUrl(path, "ref=shared&option=english", "#song-lyrics", "meaning"), path+"?ref=shared&option=meaning#song-lyrics");
  assert.equal(lyricsModeUrl(path, "option=romanized&option=meaning&ref=shared", "", "romanized"), path+"?option=romanized&ref=shared");
  assert.equal(lyricsModeUrl(path, "ref=shared&option=meaning", "#lyrics", "burmese"), path+"?ref=shared#lyrics");
  assert.equal(lyricsModeUrl(path, "option=meaning", "", "burmese"), path);
  assert.equal(lyricsModeUrl(path, "", "", "burmese"), null);
  assert.equal(lyricsModeUrl(path, "option=meaning&ref=shared", "", "meaning"), null);
});
