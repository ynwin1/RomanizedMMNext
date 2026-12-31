import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import LyricsPanels from "@/app/components/music-box/LyricsPanels";
import { LYRIC_MODES, LYRIC_LANGUAGES } from "@/app/components/sync-lyrics/lyrics-mode";

const lyrics = {burmese: "BURMESE_FIXTURE", romanized: "ROMANIZED_FIXTURE", meaning: "MEANING_FIXTURE"};
const headings = {burmese: "Burmese lyrics", romanized: "Romanized lyrics", meaning: "English meaning"};
const style = {fontSize: "16px", lineHeight: 1.9};

test("each selectable format is present once in the initial HTML, with one visible panel", () => {
  for (const selectedOption of LYRIC_MODES) {
    const called: string[] = [];
    const html = renderToStaticMarkup(createElement(LyricsPanels, {
      lyrics, selectedOption, headings, style, unavailable: "Unavailable",
      renderActive: (text: string) => { called.push(text); return createElement("button", {type: "button"}, text); },
    }));
    assert.deepEqual(called, [lyrics[selectedOption]], "only the selected version uses the interactive renderer");
    for (const mode of LYRIC_MODES) {
      const match = html.match(new RegExp(`<div id="lyrics-panel-${mode}"[^>]*>`));
      assert.ok(match);
      assert.equal(match[0].includes('hidden'), mode !== selectedOption);
      assert.equal(html.split(lyrics[mode]).length - 1, 1);
      assert.ok(html.includes(`lang="${LYRIC_LANGUAGES[mode]}"`));
      assert.ok(html.includes(headings[mode]));
    }
    assert.equal((html.match(/<button/g) ?? []).length, 1, "inactive panels never emit seek controls");
  }
});

test("inactive timestamped text is readable, without exposing timing markers or injecting HTML", () => {
  const html = renderToStaticMarkup(createElement(LyricsPanels, {
    lyrics: {...lyrics, romanized: "[01:23]TEST_LINE\n\n<TEST_TAG>"},
    selectedOption: "burmese", headings, style, unavailable: "Unavailable",
    renderActive: (text: string) => text,
  }));
  assert.ok(html.includes("TEST_LINE"));
  assert.ok(html.includes("&lt;TEST_TAG&gt;"));
  assert.ok(!html.includes("[01:23]"));
  assert.ok(!html.includes("<TEST_TAG>"));
});

test("missing content is explicitly unavailable, not replaced by another format", () => {
  const html = renderToStaticMarkup(createElement(LyricsPanels, {
    lyrics: {...lyrics, meaning: "  \n"}, selectedOption: "meaning", headings, style, unavailable: "Unavailable",
    renderActive: () => {throw new Error("must not render empty active text");},
  }));
  assert.ok(html.includes("Unavailable"));
  assert.ok(!html.includes("MEANING_FIXTURE"));
  assert.ok(html.includes("BURMESE_FIXTURE"));
});
