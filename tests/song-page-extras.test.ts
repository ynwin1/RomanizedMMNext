import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadSongPageExtras} from "@/app/lib/song-page-extras";
import {lyricTimingFingerprint} from "@/modules/songs/application/lyric-timing.fingerprint";
import type {LyricTimingTrack} from "@/modules/songs/domain/lyric-timing.types";

const videoId = "abcdefghijk";
const otherId = "01234567890";
const lyrics = {version:2 as const,entries:[{kind:"line" as const,burmese:"မင်္ဂလာပါ",romanized:"mingalar par",meaning:"Hello"}]};
const song = {mmid:203,lyricsV2:lyrics,youtubeLink:[
  "https://youtu.be/"+videoId, "https://www.youtube.com/watch?v="+videoId,
  "invalid URL", "https://youtu.be/"+otherId,
]};
const track: LyricTimingTrack = {
  version:1, youtubeVideoId:videoId, lyricsFingerprint:lyricTimingFingerprint(lyrics),
  status:"published", lines:[{entryIndex:0,startMs:1000,endMs:2000}],
};

test("optional reads start in parallel, deduplicate videos and preserve playback order", async () => {
  const started:string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release=resolve; });
  const loading = loadSongPageExtras(song,{
    lyricTimingService:{async loadPublishedForSong(snapshot,id){
      assert.equal(snapshot,song); started.push(id); await gate;
      return id===videoId ? track : null;
    }},
    moodometerService:{async publicResultForSong(snapshot){assert.equal(snapshot,song);started.push("mood");await gate;return null;}},
    songCoverService:{async approved(mmid){assert.equal(mmid,song.mmid);started.push("covers");await gate;return [];}},
    onError(){assert.fail("Unexpected error");},
  });
  try { assert.deepEqual(started,[videoId,otherId,"mood","covers"]); } finally { release(); }
  const result=await loading;
  assert.deepEqual(result.timing,{lyricsV2:lyrics,videoIds:[videoId,videoId,"",otherId],tracks:{[videoId]:track}});
  assert.equal(result.publishedMood,null);
  assert.deepEqual(result.covers,[]);
});

test("a failing extra does not hide other valid extras", async () => {
  const errors:string[]=[];
  const result=await loadSongPageExtras(song,{
    lyricTimingService:{async loadPublishedForSong(_song,id){if(id===otherId)throw new Error("timing"); return track;}},
    moodometerService:{async publicResultForSong(){throw new Error("mood");}},
    songCoverService:{async approved(){throw new Error("covers");}},
    onError(message){errors.push(message);},
  });
  assert.deepEqual(result.timing?.tracks,{[videoId]:track});
  assert.equal(result.publishedMood,null);
  assert.deepEqual(result.covers,[]);
  assert.deepEqual(errors.sort(),["Failed to load approved song covers","Failed to load published Moodometer"]);
});

test("songs without structured lyrics do not query timing tracks", async () => {
  const result=await loadSongPageExtras({...song,lyricsV2:undefined},{
    lyricTimingService:{async loadPublishedForSong(){assert.fail("Unexpected timing lookup");}},
    moodometerService:{async publicResultForSong(){return null;}},
    songCoverService:{async approved(){return [];}},
    onError(){assert.fail("Unexpected error");},
  });
  assert.equal(result.timing,undefined);
});

test("metadata and render share a request-scoped song loader", () => {
  const source=readFileSync("app/(pages)/[locale]/(songs)/song/[name]/[id]/page.tsx","utf8");
  assert.match(source,/const getSongPage = cache\(\(mmid: number\) => songService\.getSongPage\(mmid\)\)/);
  assert.equal((source.match(/await getSongPage\(parsed\.data\)/g) ?? []).length,2);
  assert.equal((source.match(/songService\.getSongPage\(/g) ?? []).length,1);
});
