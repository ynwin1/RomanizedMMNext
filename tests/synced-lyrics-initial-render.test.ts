import test from "node:test";
import assert from "node:assert/strict";
import { parseLyricsWithTimestamps, selectLyricsText, activeLegacyLyricIndex } from "@/app/components/sync-lyrics/lyrics-parser";

test("Burmese lyrics are selected and parsed synchronously for the initial render", () => {
  const lyrics = {
    burmese: "မင်္ဂလာပါ\n\nငါ ချစ်တယ်",
    romanized: "Mingalar par\n\nNgar chit tal",
    meaning: "Hello\n\nI love you",
  };
  const selected = selectLyricsText(lyrics, "burmese");
  assert.deepEqual(parseLyricsWithTimestamps(selected), [
    { text: "မင်္ဂလာပါ", startTime: -1 },
    { text: "", startTime: -1 },
    { text: "ငါ ချစ်တယ်", startTime: -1 },
  ]);
  assert.equal(selectLyricsText(lyrics, "romanized"), lyrics.romanized);
  assert.equal(selectLyricsText(lyrics, "meaning"), lyrics.meaning);
  assert.equal(selectLyricsText(lyrics, "unexpected"), lyrics.burmese);
});

test("timestamped lyrics preserve human-readable text and sync offsets", () => {
  assert.deepEqual(parseLyricsWithTimestamps("[01:23]မင်း ကို ချစ်\nPlain lyric"), [
    { text: "မင်း ကို ချစ်", startTime: 83 },
    { text: "Plain lyric", startTime: -1 },
  ]);
});

test("legacy highlight is computed in one render and clears before the first timestamp", () => {
  const lines = parseLyricsWithTimestamps("Intro\n[00:02]First\n[00:10]Second");
  assert.equal(activeLegacyLyricIndex(lines, 0), -1);
  assert.equal(activeLegacyLyricIndex(lines, 2), 1);
  assert.equal(activeLegacyLyricIndex(lines, 9.5), 1);
  assert.equal(activeLegacyLyricIndex(lines, 10), 2);
  assert.equal(activeLegacyLyricIndex(lines, 1), -1);
  assert.equal(activeLegacyLyricIndex([], 10), -1);
});
