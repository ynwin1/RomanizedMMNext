import type { SongEntity } from "@/modules/songs/domain/song.types";
import type { LyricTimingService } from "@/modules/songs/application/lyric-timing.service";
import { extractYouTubeVideoId } from "@/modules/songs/application/lyric-timing.service";
import type { MoodometerService } from "@/modules/songs/application/moodometer.service";
import type { SongCoverService } from "@/modules/songs/application/song-cover.service";

type SongSnapshot = Pick<SongEntity, "mmid" | "youtubeLink" | "lyricsV2">;
type Dependencies = {
    lyricTimingService: Pick<LyricTimingService, "loadPublishedForSong">;
    moodometerService: Pick<MoodometerService, "publicResultForSong">;
    songCoverService: Pick<SongCoverService, "approved">;
    onError: (message: string, error: unknown) => void;
};

/** Load independent optional sections together, without re-reading the song. */
export async function loadSongPageExtras(song: SongSnapshot, deps: Dependencies) {
    const videoIds = (song.youtubeLink ?? []).map(url => extractYouTubeVideoId(url) ?? "");
    const uniqueIds = song.lyricsV2 ? [...new Set(videoIds.filter(Boolean))] : [];
    const [tracks, publishedMood, covers] = await Promise.all([
        Promise.all(uniqueIds.map(async videoId => {
            try {
                const track = await deps.lyricTimingService.loadPublishedForSong(song, videoId);
                return track ? [[videoId, track] as const] : [];
            } catch { return []; }
        })),
        deps.moodometerService.publicResultForSong(song).catch(error => {
            deps.onError("Failed to load published Moodometer", error);
            return null;
        }),
        deps.songCoverService.approved(song.mmid).catch(error => {
            deps.onError("Failed to load approved song covers", error);
            return [];
        }),
    ]);
    const entries = tracks.flat();
    const timing = song.lyricsV2 && entries.length
        ? { lyricsV2: song.lyricsV2, videoIds, tracks: Object.fromEntries(entries) }
        : undefined;
    return { timing, publishedMood, covers };
}
