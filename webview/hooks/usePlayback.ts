import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EpisodePreviewData } from "../../src/types";

type Camera = EpisodePreviewData["cameras"][number];

export interface PlaybackController {
  frame: number;
  isPlaying: boolean;
  speed: number;
  loop: boolean;
  setIsPlaying: (next: boolean | ((prev: boolean) => boolean)) => void;
  setSpeed: (next: number) => void;
  setLoop: (next: boolean | ((prev: boolean) => boolean)) => void;
  seek: (target: number) => void;
  registerVideo: (key: string, video: HTMLVideoElement | null) => void;
}

export function usePlayback(
  cameras: Camera[],
  episodeKey: string,
  fps: number,
  totalFrames: number,
): PlaybackController {
  const [frame, setFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const frameRef = useRef(0);
  const offsets = useMemo(
    () => new Map(cameras.map((camera) => [camera.key, camera.shardFrameRange?.[0] ?? 0])),
    [cameras],
  );
  const timing = useRef({ fps, totalFrames, offsets, speed });
  timing.current = { fps: Math.max(1, fps), totalFrames, offsets, speed };

  const setEpisodeFrame = useCallback((next: number) => {
    frameRef.current = next;
    setFrame(next);
  }, []);

  const seek = useCallback((target: number) => {
    const { fps, totalFrames, offsets } = timing.current;
    const clamped = Math.min(Math.max(0, totalFrames - 1), Math.max(0, target));
    for (const [key, video] of videos.current) {
      video.currentTime = mediaTime(clamped, offsets.get(key), fps);
    }
    setEpisodeFrame(clamped);
  }, [setEpisodeFrame]);

  const registerVideo = useCallback((key: string, video: HTMLVideoElement | null) => {
    if (!video) {
      videos.current.delete(key);
      return;
    }
    const { fps, offsets, speed } = timing.current;
    video.currentTime = mediaTime(frameRef.current, offsets.get(key), fps);
    video.playbackRate = speed;
    videos.current.set(key, video);
  }, []);

  useEffect(() => {
    seek(0);
  }, [episodeKey, offsets, seek]);

  useEffect(() => {
    for (const video of videos.current.values()) video.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const { fps, totalFrames, offsets } = timing.current;
      for (const [key, video] of videos.current) {
        if (video.readyState < 2 || video.error) continue;
        const current = Math.max(0, video.currentTime * fps - (offsets.get(key) ?? 0));
        const last = Math.max(0, totalFrames - 1);
        if (video.ended || current >= last) {
          if (!loop) {
            setEpisodeFrame(Math.min(current, last));
            setIsPlaying(false);
            return;
          }
          seek(0);
          for (const video of videos.current.values()) {
            if (video.paused) void video.play().catch(() => {});
          }
        } else {
          setEpisodeFrame(current);
        }
        break;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, loop, seek, setEpisodeFrame]);

  return { frame, isPlaying, speed, loop, setIsPlaying, setSpeed, setLoop, seek, registerVideo };
}

function mediaTime(frame: number, offset: number | undefined, fps: number): number {
  return (frame + (offset ?? 0)) / fps;
}
