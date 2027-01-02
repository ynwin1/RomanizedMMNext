import {createHash} from "node:crypto";

/** Bind a proposed repair to the complete observed array, including legacy fields. */
export function songArtistFingerprint(credits: unknown): string {
  return createHash("sha256").update(JSON.stringify(credits ?? null)).digest("hex");
}

export type SongArtistLinkPatch = {index: number; slug: string; artistId: string};
