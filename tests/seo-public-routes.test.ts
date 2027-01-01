import test from 'node:test';
import assert from 'node:assert/strict';
import { isAnonymousSeoRoute, isPublicSeoAssetRoute } from '@/shared/seo-public-routes';

test('root and localized public pages bypass Clerk browser handshake', () => {
  assert.equal(isAnonymousSeoRoute('/'), true);
  for (const locale of ['en', 'my']) {
    for (const path of [
      '', '/about', '/song-catalogue', '/artist-catalogue', '/song-request',
      '/playlists', '/moods', '/game-modes', '/game-modes/guess-the-lyrics',
      '/game-modes/guess-the-song', '/artist/myo-gyi', '/artist/bunny-phyoe',
      '/song/ElysianVeil/202', '/song/ToTheMoonAndBack/203', '/song/WayThwarLal/19',
    ]) {
      assert.equal(isAnonymousSeoRoute(`/${locale}${path}`), true, path);
      assert.equal(isAnonymousSeoRoute(`/${locale}${path}/`), true, path);
    }
  }
});

test('public query parameters do not affect the pathname decision', () => {
  for (const path of [
    '/en/artist-catalogue?page=2&q=myo',
    '/my/song/ElysianVeil/202?option=meaning',
    '/en/playlists?genre=pop',
  ]) {
    assert.equal(isAnonymousSeoRoute(new URL(path, 'https://www.romanizedmm.com').pathname), true, path);
  }
});

test('admin, API, private, callbacks and unrelated routes continue through Clerk middleware', () => {
  for (const path of [
    '/admin', '/admin/songs', '/en/admin', '/my/admin/songs', '/api/admin/song',
    '/api/playlist-submissions', '/trpc/foo', '/__clerk/foo', '/en/account',
    '/en/private', '/en/sign-in', '/en/song/ElysianVeil/202/edit',
    '/en/artist/myo-gyi/edit', '/en/artist-catalogue-extra', '/en/playlists/drafts',
    '/en/song-request/success', '/en/song-request/error', '/en/game-modes/unknown',
    '/en/unknown', '/fr', '/fr/artist/myo-gyi', '/english', '/artist/myo-gyi',
    '/en//artist/myo-gyi', '/en/song/ElysianVeil/202//',
  ]) {
    assert.equal(isAnonymousSeoRoute(path), false, path);
  }
});

test("only public root crawler resources bypass Clerk and locale middleware", () => {
  for (const path of ["/sitemap.xml", "/robots.txt"]) assert.equal(isPublicSeoAssetRoute(path), true);
  for (const path of ["/admin/sitemap.xml", "/api/sitemap.xml", "/en/robots.txt", "/private"]) assert.equal(isPublicSeoAssetRoute(path), false);
});

test("anonymous artist correction form is public but other artist subroutes remain protected", () => {
  for (const locale of ["en","my"]) {
    assert.equal(isAnonymousSeoRoute(`/${locale}/artist/myo-gyi/suggest`),true);
    assert.equal(isAnonymousSeoRoute(`/${locale}/artist/myo-gyi/suggest/admin`),false);
  }
});
