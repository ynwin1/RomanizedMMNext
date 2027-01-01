import test from "node:test";
import assert from "node:assert/strict";
import { renderSongRequestFulfilledEmail, renderSongRequestTestEmail } from "@/modules/requests/application/song-request-notification-email";
import { songPath, localizedUrl } from "@/app/lib/seo-urls";

const song = {
  songName: "မိုးရေ & You (Live)",
  artistName: [{ name: "မြန်မာ" }, { name: "Second Artist" }],
  mmid: 123,
};

test("fulfilled email uses the canonical English song link and published artist information in both formats", () => {
  const email = renderSongRequestFulfilledEmail(song);
  const url = localizedUrl("en", songPath(song.songName, song.mmid));
  assert.equal(email.subject, "Your requested song is ready: မိုးရေ & You (Live)");
  assert.match(email.html, /<title>Your requested song is ready: မိုးရေ &amp; You \(Live\)<\/title>/);
  assert.match(email.text, /မိုးရေ & You \(Live\)/);
  assert.match(email.html, /မိုးရေ &amp; You \(Live\)/);
  assert.match(email.text, /မြန်မာ, Second Artist/);
  assert.match(email.html, /မြန်မာ, Second Artist/);
  assert.ok(email.html.includes('href="' + url.replaceAll("&", "&amp;") + '"'));
  assert.ok(email.text.includes(url));
  assert.match(email.html, /role="presentation"/);
  assert.match(email.html, /viewport/);
  assert.match(email.html, /View your song/);
  assert.match(email.text, /provided an email address for notification/);
});

test("template escapes malicious catalogue text and derives every link from the trusted origin", () => {
  const input = {
    songName: 'A <img src=x onerror="alert(1)"> & "B"\nMore',
    artistName: [{ name: "<script>alert('x')</script>" }],
    mmid: 5,
  };
  const email = renderSongRequestFulfilledEmail(input);
  assert.doesNotMatch(email.html, /<img|<script|onerror="/i);
  assert.match(email.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(email.html, /&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;/);
  const links = [...email.html.matchAll(/href="([^"]+)"/g)].map(match => match[1].replaceAll("&amp;", "&"));
  assert.ok(links.length > 0);
  assert.ok(links.every(link => new URL(link).origin === "https://www.romanizedmm.com"));
  assert.doesNotMatch(email.subject, /[\r\n]/);
  assert.equal(email.subject, 'Your requested song is ready: A <img src=x onerror="alert(1)"> & "B" More');
  assert.match(email.html, /<title>Your requested song is ready: A &lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; &quot;B&quot; More<\/title>/);
});

test("template refuses an incomplete canonical song", () => {
  for (const mmid of [0, -1, 1.2, NaN, Infinity]) {
    assert.throws(() => renderSongRequestFulfilledEmail({ ...song, mmid }));
  }
  assert.throws(() => renderSongRequestFulfilledEmail({ ...song, songName: "  " }));
  assert.throws(() => renderSongRequestFulfilledEmail({ ...song, artistName: [] }));
  assert.throws(() => renderSongRequestFulfilledEmail({ ...song, artistName: [{ name: " " }] }));
});

test("test template is clearly labelled, uses synthetic metadata and has a working catalogue link", () => {
  const email = renderSongRequestTestEmail();
  assert.equal(email.subject, "[TEST] Your requested song is ready: Sample Song");
  for (const content of [email.html, email.text]) {
    assert.match(content, /Sample Song/);
    assert.match(content, /Sample Artist/);
    assert.match(content, /This is a sample email for testing/);
    assert.match(content, /No song request was processed/);
    assert.match(content, /https:\/\/www\.romanizedmm\.com\/en\/song-catalogue/);
    assert.doesNotMatch(content, /www\.romanizedmm\.com\/en\/song\//);
  }
});

test("both email variants keep an unfilled bordered card and use only a black button with white text", () => {
  for (const email of [renderSongRequestFulfilledEmail(song), renderSongRequestTestEmail()]) {
    const fills = [...email.html.matchAll(/(?:background(?:-color)?:\s*|bgcolor=")(#[0-9a-f]{6})/gi)]
      .map(match => match[1].toUpperCase());
    assert.deepEqual(fills, ["#000000", "#000000"], "only the button has a background fill");
    assert.match(email.html, /max-width:600px;border:1px solid #DADADA/);
    assert.match(email.html, /style="border:1px solid #DADADA;border-radius:4px;"/);
    assert.match(email.html, /bgcolor="#000000"[^>]*>\s*<a [^>]*color:#FFFFFF;[^>]*>View (?:your song|song catalogue)<\/a>/);
    assert.doesNotMatch(email.html, /#(?:F6F5ED|1F3831|E6EDE5|246650|D0DDD3|52655D)/i);
    assert.doesNotMatch(email.html, /Discover Myanmar Music/);
    assert.match(email.html, /Your song is ready!/);
    assert.match(email.html, /Thank you for supporting Myanmar music!/);
  }
});
