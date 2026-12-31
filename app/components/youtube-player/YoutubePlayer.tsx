"use client";
import React, { useEffect, useRef, useState } from 'react';
import { useInView } from "react-intersection-observer";
import type ReactPlayer from "react-player";
import dynamic from "next/dynamic";
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { parseYouTubeVideoId } from "@/modules/songs/application/song-cover.youtube";
import { createSeekQueue } from "./playback-intent";

// Load only the YouTube provider, and only after the visitor requests playback.
// Keep it client-only to avoid ReactPlayer SSR hydration divergence.
const BrowserReactPlayer = dynamic(() => import("react-player/youtube"), {
    ssr: false,
    loading: () => <div className="flex h-full w-full items-center justify-center bg-background text-sm text-muted" role="status">Loading video player…</div>,
});

interface YoutubePlayerProps {
    links: string[];
    onProgress: (playedSeconds: number) => void;
    onVideoChange?: (index: number) => void;
}

const YoutubePlayer = ({links, onProgress, onVideoChange}: YoutubePlayerProps) => {
    const [isFixed, setIsFixed] = useState(false);
    const [currentLinkIdx, setCurrentLinkIdx] = useState(0);
    const [activated, setActivated] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [failed, setFailed] = useState(false);
    const [seekQueue] = useState(createSeekQueue);
    const selectedIndex = useRef(0);
    const { ref, inView } = useInView({
        threshold: 0,
        rootMargin: "-50px 0px"
    });
    const videoId = parseYouTubeVideoId(links[currentLinkIdx] ?? "");
    const thumbnail = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null;

    useEffect(() => {
        const timer = setTimeout(() => setIsFixed(activated && !inView), 100);
        return () => clearTimeout(timer);
    }, [activated, inView]);

    useEffect(() => {
        const handleSeekEvent = (e: Event) => {
            const time = (e as CustomEvent).detail?.time;
            if (!seekQueue.request(time)) return;
            setFailed(false);
            setActivated(true);
            setPlaying(true);
        };
        window.addEventListener('seek-youtube', handleSeekEvent);
        return () => window.removeEventListener('seek-youtube', handleSeekEvent);
    }, [seekQueue]);

    const activate = () => {
        setFailed(false);
        setActivated(true);
        setPlaying(true);
    };

    const handleReady = (player: ReactPlayer) => {
        if (selectedIndex.current !== currentLinkIdx) return;
        seekQueue.ready(seconds => {
            // Explicit units also handle fractional-second offsets correctly.
            player.seekTo(seconds, "seconds");
            player.getInternalPlayer()?.playVideo();
        });
    };

    const changeVideo = (direction: -1 | 1) => {
        const next = Math.min(links.length - 1, Math.max(0, currentLinkIdx + direction));
        if (next === currentLinkIdx) return;
        seekQueue.reset();
        selectedIndex.current = next;
        setPlaying(false);
        setFailed(false);
        setCurrentLinkIdx(next);
        onVideoChange?.(next);
    };

    const handleError = () => {
        if (selectedIndex.current !== currentLinkIdx) return;
        seekQueue.reset();
        setActivated(false);
        setPlaying(false);
        setFailed(true);
    };

    return (
        <div ref={ref} className="flex w-full min-w-0 flex-col items-center justify-center mb-4">
            {/* Reserve the same responsive space even when the active video floats. */}
            <div className="relative aspect-video w-[30vw] max-w-full max-md:w-[80vw]">
                <div className={activated && isFixed
                    ? "fixed bottom-[calc(12px+env(safe-area-inset-bottom,0px))] right-3 z-30 h-[226px] w-[400px] max-md:h-[113px] max-md:w-[200px]"
                    : "relative h-full w-full"}>
                    {activated ? (
                        <BrowserReactPlayer
                            key={currentLinkIdx}
                            url={links[currentLinkIdx]}
                            width="100%"
                            height="100%"
                            controls={true}
                            playing={playing}
                            className="absolute top-0 left-0"
                            onReady={handleReady}
                            onProgress={state => { if (selectedIndex.current === currentLinkIdx) onProgress(state.playedSeconds); }}
                            onPlay={() => { if (selectedIndex.current === currentLinkIdx) setPlaying(true); }}
                            onPause={() => { if (selectedIndex.current === currentLinkIdx) setPlaying(false); }}
                            onEnded={() => { if (selectedIndex.current === currentLinkIdx) setPlaying(false); }}
                            onError={handleError}
                        />
                    ) : (
                        <button type="button" aria-label={failed ? "Retry video playback" : "Play YouTube video"}
                            onClick={activate}
                            className="group relative flex h-full w-full items-center justify-center overflow-hidden rounded-md bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                            {thumbnail && (
                                // The canonical YouTube thumbnail is a lightweight preview, not an embed.
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={thumbnail} alt="" loading="lazy" decoding="async" width={480} height={360}
                                    className="absolute inset-0 h-full w-full object-cover opacity-80" />
                            )}
                            <span className="relative flex items-center gap-2 rounded-full bg-black/85 px-4 py-3 text-sm font-semibold text-white shadow-md group-hover:bg-black">
                                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 fill-current"><path d="M8 5v14l11-7z" /></svg>
                                {failed ? "Retry video" : "Play video"}
                            </span>
                        </button>
                    )}
                </div>
            </div>
            {failed && videoId && <a href={`https://www.youtube.com/watch?v=${videoId}`}
                target="_blank" rel="noopener noreferrer" className="mt-2 text-sm text-accent underline">Watch on YouTube instead</a>}
            {links.length > 1 && (
                <div className="flex justify-center items-center gap-2 mt-4">
                    <button type="button" aria-label="Previous video"
                        className="transform transition-all duration-300 hover:scale-90 hover:text-accent"
                        onClick={() => changeVideo(-1)} disabled={currentLinkIdx === 0}>
                        <ChevronLeftIcon className="w-8 h-8" />
                    </button>
                    <button type="button" aria-label="Next video"
                        className="transform transition-all duration-300 hover:scale-90 hover:text-accent"
                        onClick={() => changeVideo(1)} disabled={currentLinkIdx === links.length - 1}>
                        <ChevronRightIcon className="w-8 h-8" />
                    </button>
                </div>
            )}
        </div>
    );
};

export default YoutubePlayer;
