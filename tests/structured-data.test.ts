import test from "node:test";
import assert from "node:assert/strict";
import { httpsUrl, recordingIdentityLinks, uniqueHttpsUrls } from "@/app/lib/structured-data";

test("structured data URL validation rejects unsafe and malformed URLs", () => {
  for (const bad of ["", "https://", "javascript:alert(1)", "/foo", "http://example.com", "https://user:pass@example.com", "https://example.com/a b", "https://example.com\\foo", "https://example.com/\nfoo"]) {
    assert.equal(httpsUrl(bad), undefined, bad);
  }
  assert.equal(httpsUrl(" https://example.com/photo.jpg "), "https://example.com/photo.jpg");
  assert.deepEqual(uniqueHttpsUrls(["https://example.com", "https://example.com", "", undefined]), ["https://example.com"]);
});

test("recording sameAs accepts track pages, not playlists, albums or spoofed hosts", () => {
  assert.deepEqual(recordingIdentityLinks("https://open.spotify.com/intl-de/track/abc", "https://music.apple.com/us/song/name/123"), [
    "https://open.spotify.com/intl-de/track/abc",
    "https://music.apple.com/us/song/name/123",
  ]);
  assert.deepEqual(recordingIdentityLinks("https://open.spotify.com.evil.test/track/abc", "https://music.apple.com/us/album/name/123?i=abc"), []);
  assert.deepEqual(recordingIdentityLinks("https://open.spotify.com/artist/abc", "https://music.apple.com/us/playlist/name/123"), []);
});
