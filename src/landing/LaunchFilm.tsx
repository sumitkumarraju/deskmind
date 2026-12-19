// The launch film (built in video/). Lazy chunk: the landing's initial JS is unchanged.
// Browsers only autoplay muted video, so it plays muted, inline and looping while the section is on
// screen and pauses when it leaves; "Sound on" unmutes and restarts it so the narration is heard
// from "Introducing Deskmind". Nothing is fetched until the player is near the viewport
// (preload="none", sources mounted late). Reduced motion: no autoplay; the poster and a "Play film" button.
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { ClosedCaptioning, Pause, Play, SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react';
import './LaunchFilm.css';

const SRC = '/video/deskmind-launch';
const TITLE_ID = 'film-player-title';

function showCaptions(v: HTMLVideoElement, on: boolean) {
  const track = v.textTracks[0];
  if (track) track.mode = on ? 'showing' : 'hidden';
}

export function LaunchFilm() {
  const wrap = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion() ?? false;
  const [near, setNear] = useState(false);
  const [inView, setInView] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [captions, setCaptions] = useState(true);
  // Set once the viewer pauses: autoplay must not override them when the section re-enters.
  const [userPaused, setUserPaused] = useState(false);
  const heard = useRef(false);

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNear(true); // eslint-disable-line react-hooks/set-state-in-effect -- no observer: load at once
      return;
    }
    const nearIo = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '50% 0px' });
    const viewIo = new IntersectionObserver((e) => setInView(e[0]?.isIntersecting ?? false), { threshold: 0.5 });
    nearIo.observe(el);
    viewIo.observe(el);
    return () => {
      nearIo.disconnect();
      viewIo.disconnect();
    };
  }, []);

  // Sources mount when near; load them so the poster can hand over to the first frame.
  useEffect(() => {
    if (near) video.current?.load();
  }, [near]);

  // Autoplay while in view (muted), pause when it leaves.
  useEffect(() => {
    const v = video.current;
    if (!v || !near) return;
    if (inView && !reduce && !userPaused) v.play().catch(() => {});
    else if (!inView) v.pause();
  }, [inView, near, reduce, userPaused]);

  useEffect(() => {
    if (video.current) showCaptions(video.current, captions);
  }, [captions, near]);

  function toggle() {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      setUserPaused(false);
      v.play().catch(() => {});
    } else {
      setUserPaused(true);
      v.pause();
    }
  }

  function toggleSound() {
    const v = video.current;
    if (!v) return;
    const soundOn = muted;
    v.muted = !soundOn;
    setMuted(!soundOn);
    if (soundOn) {
      // First unmute starts the film over so the narration begins at "Introducing Deskmind".
      if (!heard.current) v.currentTime = 0;
      heard.current = true;
      setUserPaused(false);
      v.play().catch(() => {});
    }
  }

  return (
    <div
      ref={wrap}
      role="region"
      aria-labelledby={TITLE_ID}
      className="launch-film relative isolate overflow-hidden rounded-3xl bg-[oklch(0.13_0.006_260)] shadow-[0_40px_120px_-40px_rgb(0_0_0/0.55)] ring-1 ring-line"
    >
      <h3 id={TITLE_ID} className="sr-only">
        Deskmind launch film, 54 seconds, with narration and captions
      </h3>
      <video
        ref={video}
        className="block aspect-video h-auto w-full"
        poster={`${SRC}.jpg`}
        preload="none"
        muted
        loop
        playsInline
        width={1920}
        height={1080}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onClick={toggle}
      >
        {near && (
          <>
            <source src={`${SRC}.webm`} type='video/webm; codecs="vp9, opus"' />
            <source src={`${SRC}.mp4`} type="video/mp4" />
            <track kind="captions" src={`${SRC}.vtt`} srcLang="en" label="English (with Hindi)" default />
          </>
        )}
      </video>

      {/* Phones: a control bar under the picture so it stays clear. Larger screens: floating over it. */}
      <div className="flex items-center justify-between gap-2 p-2 md:absolute md:inset-x-5 md:bottom-5 md:p-0">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? 'Pause the film' : undefined}
          className={`film-glass press inline-flex h-11 items-center justify-center gap-2 rounded-full text-[14px] font-medium text-white ${playing ? 'w-11' : 'px-4'}`}
        >
          {playing ? (
            <Pause size={18} weight="fill" aria-hidden />
          ) : (
            <>
              <Play size={18} weight="fill" aria-hidden />
              Play film
            </>
          )}
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCaptions((c) => !c)}
            aria-pressed={captions}
            aria-label="Captions"
            className={`film-glass press grid size-11 place-items-center rounded-full ${captions ? 'text-white' : 'text-white/55'}`}
          >
            <ClosedCaptioning size={20} weight={captions ? 'fill' : 'regular'} aria-hidden />
          </button>
          <button
            type="button"
            onClick={toggleSound}
            className="film-glass press inline-flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-medium text-white"
          >
            {muted ? <SpeakerSlash size={18} weight="bold" aria-hidden /> : <SpeakerHigh size={18} weight="bold" aria-hidden />}
            {muted ? 'Sound on' : 'Sound off'}
          </button>
        </div>
      </div>
    </div>
  );
}
