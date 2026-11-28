import React from 'react';
import { CircleDot, ImagePlus, MessageSquareQuote, X, Zap } from 'lucide-react';

export default function CreateHubModal({ isOpen, onClose, onChoose }) {
  if (!isOpen) return null;

  const options = [
    {
      id: 'post',
      title: 'Create Post',
      desc: 'Photo, caption, music & Gemini AI Copilot',
      icon: ImagePlus,
      accent: 'from-indigo-500 to-cyan-500',
    },
    {
      id: 'story',
      title: 'Add 24h Story',
      desc: 'Ephemeral visual story with music & reactions',
      icon: CircleDot,
      accent: 'from-amber-400 via-pink-500 to-indigo-500',
    },
    {
      id: 'instant',
      title: 'Create Instant (Reel)',
      desc: 'Vertical short-form video or card with auto-playing music',
      icon: Zap,
      accent: 'from-pink-500 to-purple-600',
    },
    {
      id: 'note',
      title: 'Leave 24h Note',
      desc: '60-char thought bubble + song above Messages',
      icon: MessageSquareQuote,
      accent: 'from-emerald-400 to-cyan-500',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#0D1119] border border-white/10 overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Create on NEXIS</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-2">
          {options.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onClose();
                  onChoose(opt.id);
                }}
                className="w-full p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 flex items-center gap-3.5 text-left transition-colors"
              >
                <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${opt.accent} flex items-center justify-center text-white shrink-0`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">{opt.title}</div>
                  <div className="text-[11px] text-slate-400">{opt.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
