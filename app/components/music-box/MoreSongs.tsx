import SongCard from "@/app/components/artist/SongCard";
import { getRelatedSongs, type SongArtist } from "@/modules/songs";
import { logger } from "@/infrastructure/logging/logger";

interface MoreSongsProps {
  artists: readonly SongArtist[];
  currentSongId: number;
  locale: string;
}

// Server component: links are part of the HTML response, not a browser API waterfall.
export default async function MoreSongs({ artists, currentSongId, locale }: MoreSongsProps) {
  const songs = await getRelatedSongs(artists, currentSongId).catch(error => {
    logger.error("Failed to load related songs", error);
    return null;
  });
  if (!songs) {
    return <p role="status" className="text-center text-sm text-muted">
      {locale === "my" ? "ဆက်စပ်သီချင်းများကို ယာယီ မရနိုင်သေးပါ။" : "Related songs are temporarily unavailable."}
    </p>;
  }
  if (!songs.length) return null;

  return (
    <section aria-labelledby="related-songs-heading" className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <h2 id="related-songs-heading" className="text-xl font-semibold text-foreground">
        {locale === "my" ? "ဆက်စပ်သီချင်းများ" : "Related lyrics"}
      </h2>
      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {songs.map(song => (
          <SongCard
            songName={song.songName}
            mmid={song.mmid}
            imageLink={song.imageLink ?? ""}
            locale={locale}
            key={song.mmid}
          />
        ))}
      </div>
    </section>
  );
}
