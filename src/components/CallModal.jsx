import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, ShieldCheck, Video, VideoOff } from 'lucide-react';
import { apiFetch } from '../api/client';

function formatTimer(seconds) {
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function CallModal({ callSession, onClose, onToast }) {
  // callSession: { direction: 'outgoing'|'incoming', callId, conversationId, callType: 'audio'|'video', peer, offer? }
  const [status, setStatus] = useState(callSession?.direction === 'incoming' ? 'incoming' : 'calling');
  const [muted, setMuted] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(callSession?.callType === 'video');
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

  async function createPeerConnection() {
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
        video: callSession.callType === 'video',
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    } catch {
      setMediaNote('No camera/mic access detected — running encrypted WebRTC signaling mode');
    }
    pcRef.current = pc;
    return pc;
  }

  // Start outgoing call automatically
  useEffect(() => {
    if (!callSession || callSession.direction !== 'outgoing') return;
    let cancelled = false;

    (async () => {
      try {
        const pc = await createPeerConnection();
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: callSession.callType === 'video' });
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

  // Listen to SSE call signaling events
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

  // Active call timer
  useEffect(() => {
    if (status !== 'connected') return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  async function handleAccept() {
    try {
      const pc = await createPeerConnection();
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

  function toggleVideo() {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !videoEnabled;
      });
    }
    setVideoEnabled((v) => !v);
  }

  if (!callSession) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-3xl bg-[#0D1119] border border-white/15 overflow-hidden shadow-2xl">
        {/* Video / Avatar Stage */}
        <div className="relative h-80 bg-gradient-to-br from-indigo-950 via-[#07090E] to-cyan-950 flex flex-col items-center justify-center p-6 text-center">
          {callSession.callType === 'video' && (
            <>
              <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 w-full h-full object-cover" />
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`absolute bottom-3 right-3 w-24 h-32 rounded-2xl object-cover border-2 border-white/25 bg-black shadow-lg ${
                  videoEnabled ? 'opacity-100' : 'opacity-20'
                }`}
              />
            </>
          )}

          <div className="relative z-10 flex flex-col items-center gap-3">
            <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              DTLS-SRTP Encrypted {callSession.callType === 'video' ? 'Video' : 'Audio'} Call
            </span>

            <div className="relative">
              <img
                src={callSession.peer?.avatarUrl}
                alt={callSession.peer?.displayName}
                className={`w-24 h-24 rounded-full border-4 border-indigo-400/50 object-cover ${
                  status !== 'connected' ? 'animate-pulse' : ''
                }`}
              />
            </div>

            <div>
              <h2 className="text-lg font-extrabold text-white">{callSession.peer?.displayName}</h2>
              <p className="text-xs text-cyan-300 mt-0.5">
                {status === 'incoming'
                  ? `Incoming ${callSession.callType} call...`
                  : status === 'calling'
                  ? 'Ringing via WebRTC...'
                  : `Connected • ${formatTimer(elapsed)}`}
              </p>
              {mediaNote && <p className="text-[10px] text-slate-400 mt-1.5 max-w-xs">{mediaNote}</p>}
            </div>
          </div>
        </div>

        {/* Call Controls */}
        <div className="p-5 bg-[#07090E] border-t border-white/10 flex items-center justify-center gap-4">
          {status === 'incoming' ? (
            <>
              <button
                type="button"
                onClick={handleDecline}
                className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg"
                title="Decline"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={handleAccept}
                className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg animate-bounce"
                title="Accept Call"
              >
                <Phone className="w-6 h-6" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMute}
                className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
                  muted
                    ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                    : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                }`}
                title={muted ? 'Unmute' : 'Mute'}
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {callSession.callType === 'video' && (
                <button
                  type="button"
                  onClick={toggleVideo}
                  className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
                    !videoEnabled
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                      : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                  }`}
                  title={videoEnabled ? 'Turn off camera' : 'Turn on camera'}
                >
                  {videoEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={handleEnd}
                className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg"
                title="End Call"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
