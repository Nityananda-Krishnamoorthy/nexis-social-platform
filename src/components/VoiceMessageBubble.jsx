import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

const BAR_HEIGHTS = [35, 60, 45, 85, 70, 40, 95, 65, 50, 80, 90, 55, 45, 75, 100, 60, 40, 85, 70, 50, 65, 90, 45, 55];

function formatSec(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${m}:${rem}`;
}

export default function VoiceMessageBubble({ src, initialDuration = 0, waveform = null, isMine = false }) {
  const bars = useMemo(() => {
    if (Array.isArray(waveform) && waveform.length >= 12) {
      return waveform.slice(0, 24);
    }
    return BAR_HEIGHTS;
  }, [waveform]);
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(initialDuration || 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1);

  const progress = useMemo(() => {
    if (!duration || duration <= 0) return 0;
    return Math.min(1, currentTime / duration);
  }, [currentTime, duration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnded);
    };
  }, [src]);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      audio.playbackRate = speed;
      audio.play().then(() => setPlaying(true)).catch(() => {});
    }
  }

  function cycleSpeed(e) {
    e.stopPropagation();
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  function handleSeek(idx) {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const target = ((idx + 0.5) / BAR_HEIGHTS.length) * duration;
    audio.currentTime = target;
    setCurrentTime(target);
  }

  return (
    <div
      className="flex items-center gap-2.5 min-w-[200px] sm:min-w-[230px] py-0.5 select-none"
      data-testid="voice-message-bubble"
    >
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />

      <button
        type="button"
        onClick={togglePlay}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isMine ? 'bg-white text-indigo-600' : 'bg-indigo-600 text-white'
        }`}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
      >
        {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
      </button>

      {/* Instagram Seekable Waveform */}
      <div className="flex-1 flex items-center gap-[2px] h-7 cursor-pointer">
        {bars.map((h, idx) => {
          const active = idx / bars.length <= progress;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleSeek(idx)}
              className="flex-1 h-full flex items-center justify-center"
              aria-label={`Seek waveform ${idx + 1}`}
            >
              <span
                className={`w-full rounded-full transition-colors ${
                  active
                    ? isMine
                      ? 'bg-white'
                      : 'bg-cyan-400'
                    : isMine
                    ? 'bg-white/40'
                    : 'bg-slate-400/40'
                }`}
                style={{ height: `${Math.max(22, h)}%` }}
              />
            </button>
          );
        })}
      </div>

      <span className={`text-[10px] font-mono shrink-0 ${isMine ? 'text-white/85' : 'text-slate-400'}`}>
        {formatSec(playing ? currentTime : duration)}
      </span>

      <button
        type="button"
        onClick={cycleSpeed}
        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
          isMine ? 'bg-white/20 text-white' : 'bg-white/10 text-slate-300'
        }`}
        title="Playback speed"
      >
        {speed}x
      </button>
    </div>
  );
}
