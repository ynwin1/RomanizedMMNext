import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {readFileSync} from "node:fs";
import YoutubePlayer from "@/app/components/youtube-player/YoutubePlayer";
import {createSeekQueue} from "@/app/components/youtube-player/playback-intent";

test("cold song-page video renders an accessible thumbnail without an iframe", () => {
    const html = renderToStaticMarkup(createElement(YoutubePlayer, {
        links:["https://youtu.be/abcdefghijk","https://www.youtube.com/watch?v=01234567890"],
        onProgress:() => {},
    }));
    assert.match(html, /aria-label="Play YouTube video"/);
    assert.match(html, /https:\/\/i\.ytimg\.com\/vi\/abcdefghijk\/hqdefault\.jpg/);
    assert.match(html, /loading="lazy"/);
    assert.match(html, /aria-label="Next video"/);
    assert.doesNotMatch(html, /<iframe|Loading video player|fixed bottom-/);
});

test("unknown video URLs do not leak arbitrary hosts into thumbnail requests", () => {
    const html = renderToStaticMarkup(createElement(YoutubePlayer, {
        links:["https://youtube.com.example.test/watch?v=abcdefghijk"], onProgress:() => {},
    }));
    assert.match(html, /aria-label="Play YouTube video"/);
    assert.doesNotMatch(html, /<img|<iframe|example\.test/);
});

test("clicking lyrics before readiness queues the latest valid seek, including zero and fractional seconds", () => {
    const queue = createSeekQueue();
    const seeks: number[] = [];
    assert.equal(queue.request(-1), false);
    assert.equal(queue.request(Infinity), false);
    assert.equal(queue.request("2"), false);
    assert.equal(queue.request(5), true);
    assert.equal(queue.request(0), true);
    assert.equal(seeks.length, 0);
    queue.ready(seconds => seeks.push(seconds));
    assert.deepEqual(seeks, [0]);
    queue.request(0.25);
    assert.deepEqual(seeks, [0, 0.25]);
    queue.ready(seconds => seeks.push(seconds));
    assert.deepEqual(seeks, [0, 0.25], "ready does not replay an already consumed seek");
});

test("switching recordings clears pending and ready seek targets", () => {
    const queue = createSeekQueue();
    const old: number[] = [], next: number[] = [];
    queue.request(2);
    queue.reset();
    queue.ready(seconds => old.push(seconds));
    assert.equal(old.length, 0);
    queue.reset();
    queue.request(5);
    assert.equal(old.length, 0);
    queue.ready(seconds => next.push(seconds));
    assert.deepEqual(next, [5]);
});

test("player initialization, seek and floating display remain gated by user interaction", () => {
    const source = readFileSync("app/components/youtube-player/YoutubePlayer.tsx","utf8");
    assert.match(source, /\{activated \? \(\s*<BrowserReactPlayer/);
    assert.match(source, /playing=\{playing\}/);
    assert.match(source, /onReady=\{handleReady\}/);
    assert.match(source, /seekQueue\.request\(time\)/);
    assert.match(source, /player\.seekTo\(seconds, "seconds"\)/);
    assert.match(source, /activated && !inView/);
    assert.match(source, /seekQueue\.reset\(\)/);
    assert.match(source, /key=\{currentLinkIdx\}/);
});
