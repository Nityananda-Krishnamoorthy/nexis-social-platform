import React, { useState } from 'react';
import { ArrowUpRight, Bot, Loader2, Send, Sparkles, Wand2 } from 'lucide-react';
import { apiFetch } from '../api/client';

const QUICK_PROMPTS = [
  'Analyze my NEXIS engagement and suggest 3 high-impact post ideas',
  'Summarize what builders are talking about in the current feed',
  'Draft a concise launch announcement for an open-source React + Node project',
  'Give me 5 engaging tech conversation starters with hashtags',
];

function renderFormattedText(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-bold text-slate-900 dark:text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10 font-mono text-xs text-indigo-600 dark:text-cyan-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i} className="italic text-slate-600 dark:text-slate-300">{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default function GeminiStudio({ user, geminiStatus, onUseDraft, onRequireAuth }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Welcome to **NEXIS Gemini Studio**! I can brainstorm posts, analyze your account metrics, summarize live feed discussions, or draft replies. Pick a prompt below or ask anything.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  async function sendMessage(text) {
    if (!user) return onRequireAuth?.();
    const prompt = (text ?? input).trim();
    if (!prompt || loading) return;

    const nextMessages = [...messages, { role: 'user', content: prompt }];
    setMessages(nextMessages);
    if (text === undefined) setInput('');
    setLoading(true);

    try {
      const data = await apiFetch('/api/gemini/chat', {
        method: 'POST',
        body: JSON.stringify({ messages: nextMessages }),
      });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply, mode: data.mode, model: data.model },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `Error: ${err.message}` },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] lg:h-screen overflow-hidden">
      <div className="shrink-0 p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between backdrop-blur-xl bg-white/90 dark:bg-[#07090E]/90 z-10">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl gemini-gradient flex items-center justify-center text-white shadow-lg">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-extrabold text-slate-900 dark:text-white">NEXIS Gemini Studio</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {geminiStatus.configured
                ? `Connected: ${geminiStatus.model} (Live API)`
                : 'Smart Assistant Ready (Local Mode)'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => sendMessage(qp)}
              className="text-left p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] hover:bg-indigo-500/10 border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
              <span>{qp}</span>
            </button>
          ))}
        </div>

        <div className="space-y-3 pt-2">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="w-8 h-8 rounded-xl gemini-gradient flex items-center justify-center text-white shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-indigo-600 text-white'
                    : 'gemini-border text-slate-800 dark:text-slate-100'
                }`}
              >
                {msg.role === 'assistant' ? renderFormattedText(msg.content) : msg.content}
                {msg.role === 'assistant' && idx > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">
                      {msg.mode === 'live' ? `Live • ${msg.model}` : 'Smart Local Preview'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUseDraft?.(msg.content.slice(0, 420))}
                      className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                    >
                      Send to Composer <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-cyan-400 pl-11">
              <Loader2 className="w-4 h-4 animate-spin" /> Gemini is thinking...
            </div>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-4 border-t border-slate-200 dark:border-white/10 bg-white/80 dark:bg-[#0D1119]/90"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={user ? 'Ask NEXIS Gemini Studio anything...' : 'Sign in to chat with Gemini Studio...'}
            className="flex-1 px-4 py-3 rounded-xl bg-slate-100 dark:bg-[#07090E] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-4 py-3 rounded-xl gemini-gradient text-white font-semibold text-sm flex items-center gap-1.5 disabled:opacity-40 shadow-lg"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
