import React from 'react';

export function timeAgo(dateInput) {
  if (!dateInput) return '';
  const normalized = String(dateInput).includes('T')
    ? dateInput
    : String(dateInput).replace(' ', 'T') + 'Z';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(normalized).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(normalized).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function renderRichText(text, { onHashtagClick, onMentionClick } = {}) {
  if (!text) return null;
  const parts = String(text).split(/(#[a-zA-Z0-9_]{2,40}|@[a-zA-Z0-9_]{2,30})/g);
  return parts.map((part, idx) => {
    if (part.startsWith('#')) {
      const tag = part.slice(1).toLowerCase();
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onHashtagClick?.(tag);
          }}
          className="text-cyan-400 hover:text-cyan-300 hover:underline font-medium transition-colors"
        >
          {part}
        </button>
      );
    }
    if (part.startsWith('@')) {
      const username = part.slice(1).toLowerCase();
      const isGemini = username === 'gemini';
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMentionClick?.(username);
          }}
          className={`font-medium hover:underline transition-colors ${
            isGemini
              ? 'text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-cyan-400 to-pink-400 font-semibold'
              : 'text-indigo-400 hover:text-indigo-300'
          }`}
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}
