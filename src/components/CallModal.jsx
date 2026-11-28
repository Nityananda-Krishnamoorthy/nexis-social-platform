import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch } from '../api/client';

function formatTimer(seconds) {
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function CallModal({ callSession, onClose, onToast }) {
  // callSession: { direction: 'outgoing'|'incoming', callId, conversationId, callType: 'audio'|'video', peer, offer? }
  const [status, setStatus] = useState(callSession?.direction === 'incoming' ? 'incoming' : 'calling');
  const [callType, setCallType] = useState(callSession?.callType || 'audio');
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(callSession?.callType === 'video');
  const [facingMode, setFacingMode] = useState('user');
  const [minimized, setMinimized] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [mediaNote, setMediaNote] = useState('');

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const callIdRef = useRef(callSession?.callId || null);
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsed;

  const cleanupMedia = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  };

  // Subtle Web Audio ringtone pulse while ringing
  useEffect(() => {
    if (status !== 'calling' && status !== 'incoming') return undefined;
    let ctx = null;
    let timer = null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        ctx = new AudioCtx();
        const ringOnce = () => {
          if (!ctx || ctx.state === 'closed') return;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(status === 'incoming' ? 523.25 : 440, ctx.currentTime);
          gain.gain.setValueAtTime(0.03, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.45);
        };
        ringOnce();
        timer = setInterval(ringOnce, 2200);
      }
    } catch {
      // autoplay blocked before gesture
    }
    return () => {
      if (timer) clearInterval(timer);
      if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    };
  }, [status]);

  async function createPeerConnection(desiredType = callType, desiredFacing = facingMode) {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pc.onicecandidate = (evt) => {
      if (evt.candidate && callIdRef.current) {
        apiFetch(`/api/chat/conversations/${callSession.conversationId}/call`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'ice',
            callId: callIdRef.current,
            candidate: evt.candidate,
          }),
        }).catch(() => {});
      }
    };
    pc.ontrack = (evt) => {
      if (remoteVideoRef.current && evt.streams?.[0]) {
        remoteVideoRef.current.srcObject = evt.streams[0];
      }
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: desiredType === 'video' ? { facingMode: desiredFacing } : false,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    } catch {
      setMediaNote('No camera/mic permission — encrypted signaling active');
    }
    pcRef.current = pc;
    return pc;
  }

  useEffect(() => {
    if (!callSession || callSession.direction !== 'outgoing') return;
    let cancelled = false;

    (async () => {
      try {
        const pc = await createPeerConnection(callSession.callType, facingMode);
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: callSession.callType === 'video',
        });
        await pc.setLocalDescription(offer);
        const res = await apiFetch(`/api/chat/conversations/${callSession.conversationId}/call`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'start',
            callType: callSession.callType,
            offer,
          }),
        });
        if (!cancelled) {
          callIdRef.current = res.callId;
        }
      } catch (err) {
        onToast?.(err.message, 'error');
        onClose();
      }
    })();

    return () => {
      cancelled = true;
      cleanupMedia();
    };
  }, [callSession?.conversationId, callSession?.direction, callSession?.callType]);

  useEffect(() => {
    if (!callSession) return;
    const onCallSignal = async (evt) => {
      const data = evt.detail;
      if (Number(data.conversationId) !== Number(callSession.conversationId)) return;

      if (data.type === 'call_answered' && pcRef.current && data.answer) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
        setStatus('connected');
      } else if (data.type === 'ice_candidate' && pcRef.current && data.candidate) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
      } else if (data.type === 'call_declined') {
        onToast?.('Call declined');
        cleanupMedia();
        onClose();
      } else if (data.type === 'call_ended') {
        onToast?.(`Call ended (${formatTimer(data.durationSec || elapsedRef.current)})`);
        cleanupMedia();
        onClose();
      }
    };

    window.addEventListener('nexis:dm_call', onCallSignal);
    return () => window.removeEventListener('nexis:dm_call', onCallSignal);
  }, [callSession, onClose, onToast]);

  useEffect(() => {
    if (status !== 'connected') return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  async function handleAccept() {
    try {
      const pc = await createPeerConnection(callSession.callType, facingMode);
      if (callSession.offer) {
        await pc.setRemoteDescription(new RTCSessionDescription(callSession.offer));
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await apiFetch(`/api/chat/conversations/${callSession.conversationId}/call`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'answer',
          callId: callIdRef.current,
          callType: callSession.callType,
          answer,
        }),
      });
      setStatus('connected');
    } catch (err) {
      onToast?.(err.message, 'error');
      handleEnd();
    }
  }

  async function handleDecline() {
    if (callIdRef.current) {
      await apiFetch(`/api/chat/conversations/${callSession.conversationId}/call`, {
        method: 'POST',
        body: JSON.stringify({ action: 'decline', callId: callIdRef.current }),
      }).catch(() => {});
    }
    cleanupMedia();
    onClose();
  }

  async function handleEnd() {
    if (callIdRef.current) {
      await apiFetch(`/api/chat/conversations/${callSession.conversationId}/call`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'end',
          callId: callIdRef.current,
          durationSec: elapsedRef.current,
        }),
      }).catch(() => {});
    }
    cleanupMedia();
    onClose();
  }

  function toggleMute() {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = muted;
      });
    }
    setMuted((m) => !m);
  }

  function toggleSpeaker() {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = speakerOn;
    }
    setSpeakerOn((s) => !s);
  }

  async function toggleVideo() {
    if (callType === 'audio') {
      // Upgrade audio call to video locally
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode } });
        const videoTrack = camStream.getVideoTracks()[0];
        if (videoTrack) {
          if (!localStreamRef.current) localStreamRef.current = new MediaStream();
          localStreamRef.current.addTrack(videoTrack);
          if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
          if (pcRef.current) pcRef.current.addTrack(videoTrack, localStreamRef.current);
        }
        setCallType('video');
        setVideoEnabled(true);
      } catch {
        onToast?.('Camera permission unavailable', 'error');
      }
      return;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !videoEnabled;
      });
    }
    setVideoEnabled((v) => !v);
  }

  async function flipCamera() {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (!navigator.mediaDevices?.getUserMedia || !localStreamRef.current) return;
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing } });
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldTrack) {
        oldTrack.stop();
        localStreamRef.current.removeTrack(oldTrack);
      }
      localStreamRef.current.addTrack(newTrack);
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);
    } catch {
      onToast?.('Unable to switch camera', 'error');
    }
  }

  if (!callSession) return null;

  // Instagram-style Floating Live Call Pill when minimized
  if (minimized) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-2 rounded-full bg-emerald-600 text-white shadow-2xl border border-white/20">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex items-center gap-2 text-xs font-bold"
        >
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          <span>{callSession.peer?.displayName}</span>
          <span className="font-mono">{status === 'connected' ? formatTimer(elapsed) : 'Ringing...'}</span>
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleEnd}
          className="p-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white"
          title="End call"
        >
          <PhoneOff className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-lg sm:p-4"
      data-testid="instagram-call-modal"
    >
      <div className="relative w-full h-[100dvh] sm:h-[86vh] sm:max-h-[760px] sm:max-w-sm sm:rounded-3xl bg-[#0B0F17] border-0 sm:border sm:border-white/15 overflow-hidden shadow-2xl flex flex-col justify-between">
        {/* Blurred Avatar Backdrop */}
        <img
          src={callSession.peer?.avatarUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-25 blur-3xl scale-125 pointer-events-none"
        />

        {/* Remote Video */}
        {callType === 'video' && (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted={!speakerOn}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Top Instagram Call Bar */}
        <div className="relative z-20 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 bg-gradient-to-b from-black/70 to-transparent">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
            title="Minimize call"
            data-testid="call-minimize-btn"
          >
            <Minimize2 className="w-4 h-4" />
          </button>

          <span className="px-3 py-1 rounded-full bg-black/45 backdrop-blur border border-white/15 text-emerald-300 text-[11px] font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            End-to-End Encrypted
          </span>

          {callType === 'video' ? (
            <button
              type="button"
              onClick={flipCamera}
              className="p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
              title="Flip camera"
              data-testid="call-flip-camera-btn"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-8" />
          )}
        </div>

        {/* Floating Local PiP Video */}
        {callType === 'video' && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`absolute top-16 right-4 z-20 w-24 h-36 rounded-2xl object-cover border-2 border-white/30 bg-black shadow-xl transition-opacity ${
              videoEnabled ? 'opacity-100' : 'opacity-25'
            }`}
          />
        )}

        {/* Center Peer Info */}
        <div className="relative z-10 flex flex-col items-center justify-center text-center px-6 my-auto space-y-4">
          <div className="relative">
            <img
              src={callSession.peer?.avatarUrl}
              alt={callSession.peer?.displayName}
              className={`w-28 h-28 rounded-full border-4 border-white/25 object-cover shadow-2xl ${
                status !== 'connected' ? 'animate-pulse' : ''
              }`}
            />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-white">{callSession.peer?.displayName}</h2>
            <p className="text-xs text-slate-300 mt-0.5">@{callSession.peer?.username}</p>
            <p className="text-sm font-semibold text-cyan-300 mt-2">
              {status === 'incoming'
                ? `Incoming ${callType} call...`
                : status === 'calling'
                ? 'Ringing...'
                : formatTimer(elapsed)}
            </p>
            {mediaNote && <p className="text-[11px] text-slate-400 mt-2 max-w-xs mx-auto">{mediaNote}</p>}
          </div>
        </div>

        {/* Bottom Instagram Pill Action Dock */}
        <div className="relative z-20 px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-4 bg-gradient-to-t from-black/85 via-black/50 to-transparent">
          {status === 'incoming' ? (
            <div className="flex items-center justify-around">
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDecline}
                  className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-xl"
                  title="Decline"
                >
                  <PhoneOff className="w-7 h-7" />
                </button>
                <span className="text-xs text-slate-300 font-semibold">Decline</span>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAccept}
                  className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-xl animate-bounce"
                  title="Accept"
                >
                  {callType === 'video' ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
                </button>
                <span className="text-xs text-emerald-300 font-semibold">Accept</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/15">
              <button
                type="button"
                onClick={toggleVideo}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  !videoEnabled ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
                title={videoEnabled ? 'Turn off camera' : 'Turn on video'}
              >
                {videoEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  muted ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
                title={muted ? 'Unmute' : 'Mute'}
                data-testid="call-mute-btn"
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={toggleSpeaker}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  !speakerOn ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
                title={speakerOn ? 'Speaker off' : 'Speaker on'}
                data-testid="call-speaker-btn"
              >
                {speakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={handleEnd}
                className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg"
                title="End call"
                data-testid="call-end-btn"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
