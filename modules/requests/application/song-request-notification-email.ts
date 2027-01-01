import type { EmailContent } from "@/shared/email";
import { localizedUrl, songPath } from "@/shared/seo-urls";
import type { SongEntity } from "@/modules/songs/domain/song.types";

type NotificationSong = Pick<SongEntity, "songName" | "artistName" | "mmid">;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]!));
}

function displayText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
}

function renderEmail(input: { songName: string; artist: string; url: string; test: boolean }): EmailContent {
  const { songName, artist, url, test } = input;
  const subject = (test ? "[TEST] " : "") + "Your requested song is ready: " + songName;
  const testNotice = "This is a sample email for testing. The button opens the song catalogue.";
  const footer = test
    ? "This is a test email sent to the configured test recipient. No song request was processed."
    : "You're receiving this email because you requested a song and provided an email address for notification.";
  const safeSong = escapeHtml(songName);
  const safeArtist = escapeHtml(artist);
  const safeUrl = escapeHtml(url);
  const text = [
    "RomanizedMM",
    "",
    ...(test ? [testNotice, ""] : []),
    "Your song is ready!",
    "Good news! The song you requested has been added to RomanizedMM.",
    "",
    "Song: " + songName,
    "Artist: " + artist,
    "",
    "Explore the Burmese lyrics, romanized lyrics and English meaning.",
    (test ? "View song catalogue" : "View your song") + ": " + url,
    "",
    "Thank you for supporting Myanmar music!",
    "The RomanizedMM Team",
    "",
    footer,
  ].join("\n");

  // Inline styling and presentation tables for compatibility with common email clients.
  // The email has no tracking pixels, third-party images or JS, and content is escaped.
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;color:#171717;font-family:Arial,'Myanmar Text','Noto Sans Myanmar',sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;border:1px solid #DADADA;border-radius:6px;">
<tr><td style="padding:24px 28px 20px;border-bottom:1px solid #E5E5E5;">
<p style="margin:0;font-size:20px;line-height:1.4;font-weight:bold;">RomanizedMM</p>
</td></tr>
<tr><td style="padding:26px 28px 28px;">
${test ? `<p style="margin:0 0 16px;padding:12px;border:1px solid #DADADA;font-size:13px;line-height:1.5;">${testNotice}</p>` : ""}
<h1 style="margin:0 0 12px;font-size:25px;line-height:1.35;font-weight:bold;">Your song is ready!</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.65;">Good news! The song you requested has been added to RomanizedMM.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #DADADA;border-radius:4px;">
<tr><td style="padding:16px 18px;overflow-wrap:anywhere;word-break:break-word;">
<p style="margin:0 0 6px;font-size:13px;line-height:1.5;color:#616161;">Your requested song</p>
<p style="margin:0;font-size:20px;line-height:1.4;font-weight:bold;">${safeSong}</p>
<p style="margin:4px 0 0;font-size:15px;line-height:1.5;color:#616161;">${safeArtist}</p>
</td></tr></table>
<p style="margin:22px 0 18px;font-size:15px;line-height:1.65;">Explore the Burmese lyrics, romanized lyrics and English meaning.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" bgcolor="#000000" style="background-color:#000000;border-radius:4px;">
<a href="${safeUrl}" style="display:block;padding:13px 18px;color:#FFFFFF;text-decoration:none;font-size:15px;line-height:1.5;font-weight:bold;">${test ? "View song catalogue" : "View your song"}</a>
</td></tr></table>
<p style="margin:14px 0 24px;font-size:12px;line-height:1.6;color:#616161;overflow-wrap:anywhere;word-break:break-all;">If the button doesn't work, open this link:<br><a style="color:#171717;text-decoration:underline;" href="${safeUrl}">${safeUrl}</a></p>
<p style="margin:0;font-size:15px;line-height:1.65;">Thank you for supporting Myanmar music!<br><strong>The RomanizedMM Team</strong></p>
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #E5E5E5;font-size:12px;line-height:1.65;color:#616161;">
${escapeHtml(footer)}
</td></tr></table>
</td></tr></table>
</body></html>`;
  return { subject, html, text };
}

/** Render only from the canonical published Song, never the untrusted request title/URL. */
export function renderSongRequestFulfilledEmail(song: NotificationSong): EmailContent {
  const songName = displayText(song.songName);
  const artist = song.artistName.map(item => displayText(item.name)).filter(Boolean).join(", ");
  if (!songName || !artist || !Number.isSafeInteger(song.mmid) || song.mmid <= 0) {
    throw new Error("A published song name, artists and valid MMID are required for a notification.");
  }
  // Reuse the exact same slug and origin as the site's SEO/canonical links.
  return renderEmail({
    songName, artist, url: localizedUrl("en", songPath(song.songName, song.mmid)), test: false,
  });
}

/** Synthetic data only: never query the catalogue or a request to prepare a test email. */
export function renderSongRequestTestEmail(): EmailContent {
  return renderEmail({
    songName: "Sample Song",
    artist: "Sample Artist",
    url: localizedUrl("en", "/song-catalogue"),
    test: true,
  });
}
