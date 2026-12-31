"use client";
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { parseLyricsWithTimestamps, selectLyricsText, activeLegacyLyricIndex } from './lyrics-parser';
import ExtLinks from '../music-box/ExtLinks';
import type { LyricsV2 } from '@/modules/songs/domain/lyrics-v2.types';
import type { LyricTimingTrack } from '@/modules/songs/domain/lyric-timing.types';
import { syncedEntries, activeSyncedEntry } from './timing-display';
import LyricsSection from '../music-box/LyricsSection';
import { normalizeLyricsMode, type LyricsMode } from './lyrics-mode';

interface SyncedLyricsPlayerProps {
    timing?: { lyricsV2: LyricsV2; tracks: Record<string, LyricTimingTrack>; videoIds: string[] };
    extLinks: {
        youtube: string[] | undefined,
        spotify: string | undefined,
        apple: string | undefined
    },
    lyrics: {
        romanized: string,
        burmese: string,
        meaning: string,
        initialOption: string,
        customRenderer?: (lyrics: string) => React.ReactNode,
        onOptionChange?: (option: string) => void
    }
}

const SyncedLyricsPlayer = ({extLinks, lyrics, timing}: SyncedLyricsPlayerProps) => {
    const [currentTime, setCurrentTime] = useState(0);
    const [videoIndex, setVideoIndex] = useState(0);
    const [syncEnabled, setSyncEnabled] = useState(true);
    const track = timing?.tracks[timing.videoIds[videoIndex] ?? ""] ?? null;

    const [playerVisible, setPlayerVisible] = useState(Boolean(extLinks.youtube?.length));
    const [selectedOption, setSelectedOption] = useState<LyricsMode>(() => normalizeLyricsMode(lyrics.initialOption));
    const aligned = useMemo(() => timing?.lyricsV2 && track ? syncedEntries(timing.lyricsV2, selectedOption) : null, [timing?.lyricsV2, track, selectedOption]);
    const timingByEntry = useMemo(() => new Map(track?.lines.map(line => [line.entryIndex, line])), [track]);
    const activeEntry = syncEnabled ? activeSyncedEntry(track, Math.round(currentTime * 1000)) : null;

    // Compute the selected text during rendering, including the initial server render.
    // useEffect runs only in the browser, so it must not populate the first set of lyric lines.
    const selectedText = selectLyricsText(lyrics, selectedOption);
    const parsedLyrics = useMemo(() => parseLyricsWithTimestamps(selectedText), [selectedText]);
    const syncAvailable = Boolean(aligned) || parsedLyrics.some(lyric => lyric.startTime >= 0);
    const hasTimestamps = syncEnabled && syncAvailable;

    // Derive the legacy highlight in the current render rather than scheduling a second render.
    const activeLyricIndex = !aligned && playerVisible && hasTimestamps
        ? activeLegacyLyricIndex(parsedLyrics, currentTime) : -1;

    // Handle clicking on a lyric line to seek
    const handleLyricClick = (startTime: number) => {
        if (syncEnabled && startTime >= 0 && playerVisible) {
            const event = new CustomEvent('seek-youtube', { 
                detail: { time: startTime } 
            });
            window.dispatchEvent(event);
        }
    };

    // Add event listener for seeking
    useEffect(() => {
        const handleSeek = (e: Event) => {
        const seekEvent = e as CustomEvent;
        const time = seekEvent.detail?.time;
        if (typeof time === 'number') {
            setCurrentTime(time);
        }
    };

    window.addEventListener('youtube-progress', handleSeek);

    return () => {
        window.removeEventListener('youtube-progress', handleSeek);
        };
    }, []);

    // Handle progress update from player
    const handleProgress = useCallback((playedSeconds: number) => {
        setCurrentTime(playedSeconds);
    }, []);

    const handleVideoChange = useCallback((index: number) => {
        setVideoIndex(index);
        setCurrentTime(0);
    }, []);

    const handleTogglePlayer = useCallback((isVisible: boolean) => {
        setPlayerVisible(isVisible);
        if (!isVisible) handleVideoChange(0);
    }, [handleVideoChange]);

    // Only timestamped lines with an available player are interactive.
    const renderSyncedLyrics = () => aligned ? (
        <div className="w-full">{aligned.map(line => {
            const timingLine = timingByEntry.get(line.entryIndex);
            const seekable = syncEnabled && playerVisible && timingLine && !line.isBreak;
            const className = `block w-full whitespace-pre-wrap break-words py-1 transition-colors ${activeEntry === line.entryIndex && playerVisible ? "font-semibold text-accent" : "text-inherit"}`;
            return seekable ? <button key={line.entryIndex} type="button" className={className + " cursor-pointer text-left sm:text-center hover:text-accent-hover"} onClick={() => handleLyricClick(timingLine.startMs / 1000)}>{line.text || "\u00a0"}</button> :
                <div key={line.entryIndex} className={className}>{line.text || "\u00a0"}</div>;
        })}</div>
    ) : (
        <div className="w-full">
            {parsedLyrics.map((lyric, index) => {
                const seekable = syncEnabled && playerVisible && lyric.startTime >= 0;
                const active = seekable && index === activeLyricIndex;
                const className = `block w-full whitespace-pre-wrap break-words py-1 text-inherit transition-colors ${
                    active ? "font-semibold text-accent" : seekable ? "hover:text-accent-hover" : ""
                }`;
                return seekable ? (
                    <button type="button" key={index} className={className + " cursor-pointer text-left sm:text-center"}
                        aria-label={`Seek to lyric: ${lyric.text}`}
                        onClick={() => handleLyricClick(lyric.startTime)}>
                        {lyric.text || "\u00a0"}
                    </button>
                ) : (
                    <div key={index} className={className}>{lyric.text || "\u00a0"}</div>
                );
            })}
        </div>
    );

    return (
        <div className="flex flex-col items-center gap-8 mb-6">
            <ExtLinks 
            youtube={extLinks.youtube} 
            spotify={extLinks.spotify} 
            apple={extLinks.apple}
            playerVisible={playerVisible}
            onYoutubeToggle={handleTogglePlayer}
            onProgress={handleProgress}
            onVideoChange={handleVideoChange}
            />
            <LyricsSection 
            romanized={lyrics.romanized} 
            burmese={lyrics.burmese} 
            meaning={lyrics.meaning} 
            selectedOption={selectedOption}
            hasTimestamps={hasTimestamps}
            syncAvailable={syncAvailable}
            syncEnabled={syncEnabled}
            onSyncToggle={() => setSyncEnabled(value => !value)}
            customRenderer={renderSyncedLyrics}
            onOptionChange={setSelectedOption}
            />
        </div>
    )
}

export default SyncedLyricsPlayer
