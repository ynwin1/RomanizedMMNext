"use client";
import React from 'react';
import {useRouter} from "next/navigation";
import { songPath } from "@/app/lib/seo-urls";
import { logger } from '@/infrastructure/logging/logger';

const RandomSongButton = ({ locale }: { locale: string }) => {
    const router = useRouter();

    const redirectToRandomSong = async () => {
        try {
            const response = await fetch("/api/song/random");
            const data = await response.json();

            // process data
            const song = data.data;
            const mmid = song.mmid;

            // Use router.push for client-side navigation
            router.push(`/${locale}${songPath(song.songName, mmid)}`);
        } catch (error) {
            logger.error("Failed to fetch random song from client", error);
        }
    };

    return (
        <button 
            type="button"
            className="bg-accent text-on-accent rounded-2xl px-4 py-2 text-lg font-bold hover:bg-accent-hover transition-all duration-300"
            onClick={redirectToRandomSong}
        >
            Surprise!
        </button>
    );
};

export default RandomSongButton;
